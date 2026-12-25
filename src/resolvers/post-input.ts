/**
 * post 하위 명령의 업무 입력(`<project> <번호>`, `--id`, `--url`, URL positional)을 해석한다.
 *
 * - 업무는 내부 ID 대신 화면에 보이는 업무 번호(postNumber)로 받는다. 사용자가 UI 를 보고 바로 칠 수 있고,
 *   API 의 `postNumber` 필터로 postId 를 얻을 수 있다.
 * - positional 에 온 postId 는 자동으로 받지 않고 `--id` 를 안내한다. 15자리 경계는 임의값이라
 *   ID 체계가 바뀌면 자동 인식이 조용히 틀린다. `--id` 를 명시하는 경로는 영향받지 않는다.
 * - 입력 방식을 둘 이상 섞으면 한쪽을 조용히 고르지 않고 에러로 끝낸다.
 * - 인자 개수로 sub-id(`<comment-id>`, `<file-id>`)의 뜻을 추측하지 않는다. 실수가 모호한 에러가 된다.
 */
import type { PostClient } from "@/api/post/types.js";
import type { ProjectClient } from "@/api/project/types.js";
import { resolveProject } from "./project.js";
import { resolvePost } from "./post.js";
import { parseDoorayTaskUrl, isLikelyDoorayUrl } from "../utils/dooray-url.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../utils/exit-codes.js";
import { buildIdModeCommand } from "../utils/command-hint.js";

export type PostInputTokenType = "postId" | "postNumber" | "url" | "project";

/**
 * 입력 토큰을 형태로 분류. 추론을 '명시화' 하는 단일 분류기.
 * - url:        http(s):// 로 시작
 * - postId:     15자리 이상 numeric (Dooray postId 는 19자리, 프로젝트·멤버 ID 판정의 15+ 기준과 일관)
 * - postNumber: 1~14자리 numeric (업무 번호 #N)
 * - project:    그 외 (프로젝트 코드 등 비숫자)
 */
export function classifyPostInputToken(token: string): PostInputTokenType {
  if (/^https?:\/\//.test(token)) return "url";
  if (/^\d{15,}$/.test(token)) return "postId";
  if (/^\d+$/.test(token)) return "postNumber";
  return "project";
}

export interface PostInputArgs {
  projectArg?: string;
  postNumberArg?: string;
  idOpt?: string;
  urlOpt?: string;
  /** 기본 인증과 다른 계정으로 조회하면 공유 프로젝트 캐시를 쓰지 않는다. */
  useProjectCache?: boolean;
  /**
   * 실행된 인자 배열 (`process.argv.slice(2)`).
   * 주어지면 안내 오류가 실행한 명령을 고쳐 만든 완성 명령 한 줄을 보여준다.
   */
  argv?: string[];
}

export interface ResolvedPostInput {
  projectId: string;
  postId: string;
  projectCode: string;
  postNumber: number;
}

interface CommentUrlInput {
  projectArg?: string;
  urlOpt?: string;
  commentId: string;
  remaining: readonly (string | undefined)[];
}

/** 댓글 주소를 읽고, 댓글 ID 뒤에 오는 인자를 첨부 파일 명령에 돌려준다. */
export function parseCommentUrlInput(
  positionals: readonly (string | undefined)[],
  opts: { id?: string; url?: string; commentId?: string },
): CommentUrlInput | undefined {
  const url = opts.url || positionals[0];
  if (!url || !parseDoorayTaskUrl(url)) return undefined;

  const fragmentStart = url.indexOf("#");
  if (fragmentStart === -1) return undefined;
  const match = /^#comment-(\d+)$/.exec(url.slice(fragmentStart));
  if (!match) return undefined;

  if (opts.id) {
    throw new DoorayCliError(
      "--id와 댓글 URL은 동시에 사용할 수 없습니다.",
      EXIT_PARAM_ERROR,
    );
  }

  const commentId = match[1];
  const commentIndex = opts.url ? 0 : 1;
  const positionalCommentId = positionals[commentIndex];
  if ([opts.commentId, positionalCommentId].some((id) => id !== undefined && id !== commentId)) {
    throw new DoorayCliError(
      "URL의 댓글 ID가 별도로 입력한 댓글 ID와 다릅니다.",
      EXIT_PARAM_ERROR,
    );
  }

  return {
    projectArg: opts.url ? undefined : url,
    urlOpt: opts.url,
    commentId,
    remaining: positionals.slice(commentIndex + 1),
  };
}

const URL_FORMAT_HINT =
  "지원 형식:\n" +
  "  https://x.dooray.com/task/to/{postId}\n" +
  "  https://x.dooray.com/task/{projectId}/{postId}\n" +
  "  https://x.dooray.com/project/tasks/{postId}";

// URL 형식 목록은 URL_FORMAT_HINT 단일 소스를 참조 (중복 정의 회피)
const INPUT_HELP =
  "업무를 식별할 정보가 부족합니다. 다음 중 하나를 입력하세요:\n" +
  "  - <project> <post-number>     예: my-project 337\n" +
  "  - --id <postId>                예: --id 1234567890123456789\n" +
  `  - <Dooray URL>\n  ${URL_FORMAT_HINT}`;

async function resolveByPostId(
  client: PostClient & ProjectClient,
  postId: string,
): Promise<ResolvedPostInput> {
  const res = await client.getPostStandalone(postId);
  const d = res.result;
  return {
    projectId: d.project.id,
    projectCode: d.project.code,
    postId: d.id,
    postNumber: d.number,
  };
}

export async function resolvePostInput(
  client: PostClient & ProjectClient,
  args: PostInputArgs,
): Promise<ResolvedPostInput> {
  const { projectArg, postNumberArg, idOpt, urlOpt, useProjectCache, argv } = args;
  const hasPositional = !!projectArg || !!postNumberArg;

  // 1. --id + --url 동시 → 에러
  if (idOpt && urlOpt) {
    throw new DoorayCliError(
      "--id와 --url은 동시에 사용할 수 없습니다.",
      EXIT_PARAM_ERROR,
    );
  }

  // 2. 옵션 + positional 동시 → 에러
  if ((idOpt || urlOpt) && hasPositional) {
    throw new DoorayCliError(
      "--id/--url과 positional 인자(<project> <post-number>)는 동시에 사용할 수 없습니다.",
      EXIT_PARAM_ERROR,
    );
  }

  // 3. --url 단독
  if (urlOpt) {
    const postId = parseDoorayTaskUrl(urlOpt);
    if (!postId) {
      throw new DoorayCliError(
        `--url 형식이 올바르지 않습니다: "${urlOpt}"\n${URL_FORMAT_HINT}`,
        EXIT_PARAM_ERROR,
      );
    }
    return resolveByPostId(client, postId);
  }

  // 4. --id 단독
  if (idOpt) {
    const idType = classifyPostInputToken(idOpt);
    if (idType === "postNumber") {
      throw new DoorayCliError(
        `"${idOpt}" 는 업무 번호로 보입니다. <project> <post-number> 형식을 쓰세요:\n` +
          `  dooray post get <project> ${idOpt}`,
        EXIT_PARAM_ERROR,
      );
    }
    if (idType === "url") {
      throw new DoorayCliError(
        `"${idOpt}" 는 URL 형식입니다. --url 옵션을 쓰세요:\n` +
          `  dooray post get --url "${idOpt}"`,
        EXIT_PARAM_ERROR,
      );
    }
    // project (비숫자) 또는 postId → resolveByPostId 에 위임 (의도된 pass-through)
    // 비숫자는 ky 가 URL 인코딩 처리, 존재하지 않는 postId 이므로 서버가 404 로 거부
    return resolveByPostId(client, idOpt);
  }

  // 5. positional 1개이고 URL 형태
  if (projectArg && !postNumberArg && isLikelyDoorayUrl(projectArg)) {
    const postId = parseDoorayTaskUrl(projectArg);
    if (!postId) {
      throw new DoorayCliError(
        `Dooray URL 형식이 올바르지 않습니다: "${projectArg}"\n${URL_FORMAT_HINT}`,
        EXIT_PARAM_ERROR,
      );
    }
    return resolveByPostId(client, postId);
  }

  // 6. positional 2개
  if (projectArg && postNumberArg) {
    const numType = classifyPostInputToken(postNumberArg);
    if (numType === "postId") {
      const lead = `"${postNumberArg}" 는 내부 ID(postId)로 보입니다.\n`;
      // argv 가 없는 호출은 기존 문구를 그대로 쓴다. 완성 명령은 argv 가 있을 때만 만든다.
      if (!argv || argv.length === 0) {
        throw new DoorayCliError(
          lead +
            `업무 번호(#N)가 아닌 내부 ID 로 조회하려면 --id 옵션을 사용하세요:\n` +
            `  dooray post get --id ${postNumberArg}`,
          EXIT_PARAM_ERROR,
        );
      }
      const completed = buildIdModeCommand(
        argv,
        [projectArg, postNumberArg],
        postNumberArg,
      );
      throw new DoorayCliError(
        lead +
          `업무 번호(#N)가 아닌 내부 ID 로 지정하려면 <project> 를 빼고 --id 를 씁니다:\n` +
          `  ${completed}`,
        EXIT_PARAM_ERROR,
      );
    }
    if (numType !== "postNumber") {
      throw new DoorayCliError(
        `<post-number>가 올바르지 않습니다: "${postNumberArg}"`,
        EXIT_PARAM_ERROR,
      );
    }
    const projectId = await resolveProject(client, projectArg, { useCache: useProjectCache });
    const num = Number(postNumberArg);
    // classifyPostInputToken 이 postNumber 를 보장하므로 NaN 불가하나,
    // 분류 로직 변경 시 NaN <= 0 (false) 로 0번 조회되는 회귀 방지로 isFinite 명시
    if (!Number.isFinite(num) || num <= 0) {
      throw new DoorayCliError(
        `<post-number>가 올바르지 않습니다: "${postNumberArg}"`,
        EXIT_PARAM_ERROR,
      );
    }
    const postId = await resolvePost(client, projectId, num);
    return { projectId, projectCode: projectArg, postId, postNumber: num };
  }

  // 7. 기타: 명시적 안내 에러
  throw new DoorayCliError(INPUT_HELP, EXIT_PARAM_ERROR);
}
