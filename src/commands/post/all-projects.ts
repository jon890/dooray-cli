/**
 * `post list --all-projects` — 속한 프로젝트 전체의 업무를 같은 필터로 모은다.
 *
 * 공식 API 에 프로젝트를 가로지르는 업무 목록은 없다(`GET /project/v1/posts/{post-id}` 는 한 건이다). 프로젝트마다
 * `GET /project/v1/projects/{id}/posts`(`size` 최댓값 100)를 부른다. `toMemberIds`·`fromMemberIds`·`ccMemberIds` 와
 * `postWorkflowClasses`(backlog, registered, working, closed)는 그 요청에 실어, 업무 전체를 받은 뒤 거르지 않는다.
 * 그룹에만 배정된 업무는 `toMemberIds` 가 놓친다.
 * `GET /project/v1/projects` 는 `member=me` 이고 type 을 생략하면 public, 개인 프로젝트는 `type=private` 다. 둘 다 캐시를 쓴다.
 *
 * 호출 수: 캐시가 따뜻하면 프로젝트 수만큼이다(프로젝트마다 1페이지 20건). 캐시가 없으면 공용 목록 페이지,
 * 개인 목록 페이지, 내 정보가 더해진다. `--all` 은 프로젝트마다 100건씩 이어 받아 상한에서 멈출 수 있다.
 * 간격·상한·재시도는 `utils/bulk-budget.ts` 가 갖는다. 프로젝트 목록의 뒤 페이지가 가려지면 일부만 캐시하지 않고 멈춘다(`resolvers/project.ts`).
 *
 * 활동 피드(`GET /common/v1/streams`)로 대신하지 않는다. 목록 필터와 정렬이 없고 피드에 없는 업무가 빠진다.
 */

import type { DoorayClient } from "@/api/dooray-client.js";
import type { GetPostsParams, Post } from "@/api/post/types.js";
import type { CachedProject } from "@/cache/types.js";
import { ensureMe } from "../../resolvers/me.js";
import { ensurePrivateProjects, ensureProjects } from "../../resolvers/project.js";
import { resolveMemberByIdOrEmail } from "../../resolvers/member.js";
import { assertListNotHidden, BulkBudget, CallBudgetExceeded } from "../../utils/bulk-budget.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";

/** 완료를 빼는 서버 필터. 공식 문서의 postWorkflowClasses 값에서 closed 만 뺀다. */
export const OPEN_POST_WORKFLOW_CLASSES = ["backlog", "registered", "working"] as const;

const ORDER_FIELD = {
  createdAt: "createdAt",
  "-createdAt": "createdAt",
  postUpdatedAt: "updatedAt",
  "-postUpdatedAt": "updatedAt",
  postDueAt: "dueDate",
  "-postDueAt": "dueDate",
} as const;

export interface AllProjectListRequest {
  params: GetPostsParams;
  page: number;
  size: number;
  all: boolean;
  excludeClosed: boolean;
  budget: BulkBudget;
}

export function mergeMemberProjects(publicProjects: CachedProject[], privateProjects: CachedProject[]): CachedProject[] {
  const seen = new Set<string>();
  const merged: CachedProject[] = [];
  for (const project of [...publicProjects, ...privateProjects]) {
    if (seen.has(project.id)) continue;
    seen.add(project.id);
    merged.push(project);
  }
  return merged;
}

export function sortPosts(posts: Post[], order: string): Post[] {
  const field = ORDER_FIELD[order as keyof typeof ORDER_FIELD] ?? "createdAt";
  const descending = order.startsWith("-");
  return [...posts].sort((left, right) => {
    const leftValue = left[field] ?? "";
    const rightValue = right[field] ?? "";
    if (leftValue === "" && rightValue === "") return 0;
    if (leftValue === "") return 1;
    if (rightValue === "") return -1;
    const compared = leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
    return descending ? -compared : compared;
  });
}

function withoutClosed(posts: Post[]): Post[] {
  return posts.filter((post) => post.closed !== true && post.workflowClass !== "closed");
}

async function fetchProjectPosts(
  client: DoorayClient,
  projectId: string,
  request: AllProjectListRequest,
): Promise<{ posts: Post[]; capped: boolean }> {
  const posts: Post[] = [];
  let page = request.all ? 0 : request.page;
  const size = request.all ? 100 : request.size;
  try {
    for (;;) {
      const response = await request.budget.run(async () => {
        const pageResult = await client.getPosts(projectId, { ...request.params, page, size });
        assertListNotHidden(pageResult.totalCount, pageResult.result?.length ?? 0, "업무 목록", { page, size });
        return pageResult;
      });
      const batch = response.result ?? [];
      posts.push(...batch);
      if (!request.all) break;
      if (batch.length < size) break;
      if (response.totalCount != null && posts.length >= response.totalCount) break;
      page += 1;
    }
  } catch (error) {
    if (error instanceof CallBudgetExceeded) return { posts, capped: true };
    throw error;
  }
  return { posts, capped: false };
}

/**
 * 멤버 값 하나를 organizationMemberId 로 바꾼다.
 * 이름은 프로젝트마다 달라 여기서 받지 않는다. 호출 전에 걸러져 있어야 한다.
 */
export async function resolveAllProjectMember(
  client: DoorayClient,
  option: string,
  input: string,
  budget: BulkBudget,
  meId: () => Promise<string>,
): Promise<string> {
  if (input.toLowerCase() === "me") return meId();
  const id = await budget.run(() => resolveMemberByIdOrEmail(client, input));
  if (id == null) {
    throw new DoorayCliError(
      `--${option} 은 --all-projects 에서 프로젝트 멤버 이름으로 해석하지 않습니다. me, 멤버 id, 이메일을 주세요.`,
      EXIT_PARAM_ERROR,
    );
  }
  return id;
}

export async function collectPostsAcrossProjects(
  client: DoorayClient,
  request: AllProjectListRequest,
  memberInputs: Array<{ option: string; key: "fromMemberIds" | "toMemberIds" | "ccMemberIds"; input: string }>,
): Promise<{ posts: Post[]; capped: boolean }> {
  let mePromise: Promise<string> | undefined;
  const meId = () => (mePromise ??= ensureMe(client, (run) => request.budget.run(run)).then((me) => me.id));
  const params: GetPostsParams = { ...request.params };
  for (const member of memberInputs) {
    params[member.key] = [await resolveAllProjectMember(client, member.option, member.input, request.budget, meId)];
  }
  if (request.excludeClosed) params.postWorkflowClasses = [...OPEN_POST_WORKFLOW_CLASSES];

  const projects = mergeMemberProjects(
    await ensureProjects(client, (run) => request.budget.run(run)),
    await ensurePrivateProjects(client, (run) => request.budget.run(run)),
  );
  // 웹 방식은 여기서 넘긴 프로젝트 코드를 업무 변환에 써, 목록 응답에 코드가 없어도 프로젝트 단건을 다시 받지 않는다.
  client.rememberProjects(projects);

  const collected: Post[] = [];
  let capped = false;
  const settled = await Promise.allSettled(
    projects.map((project) => fetchProjectPosts(client, project.id, { ...request, params })),
  );
  for (const outcome of settled) {
    if (outcome.status === "rejected") throw outcome.reason;
    collected.push(...outcome.value.posts);
    if (outcome.value.capped) capped = true;
  }

  const seen = new Set<string>();
  let posts = collected.filter((post) => {
    if (seen.has(post.id)) return false;
    seen.add(post.id);
    return true;
  });
  if (request.excludeClosed) posts = withoutClosed(posts);
  return { posts: sortPosts(posts, params.order ?? "-createdAt"), capped };
}
