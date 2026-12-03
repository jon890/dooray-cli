import type { ProjectClient } from "../api/project/types.js";
import type { CachedProject } from "../cache/types.js";
import { getProjects, setProjects, getPrivateProjects, setPrivateProjects, isExpired } from "../cache/store.js";
import { PROJECTS_TTL_MS } from "../cache/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR, EXIT_RATE_LIMITED } from "../utils/exit-codes.js";
import { type ApiPace } from "../utils/bulk-budget.js";

// resolveMember 의 MEMBER_ID_RE 와 동일 패턴 — ADR-030
export const PROJECT_ID_RE = /^\d{15,}$/;

async function fetchAllProjects(
  client: ProjectClient,
  options?: { type?: string },
  pace?: ApiPace,
): Promise<CachedProject[]> {
  const run = pace ?? (<T>(fn: () => Promise<T>) => fn());
  const all: CachedProject[] = [];
  let page = 0;
  const size = 100;

  while (true) {
    const res = await run(async () => {
      const pageResult = await client.getProjects({ page, size, type: options?.type });
      const rows = pageResult.result ?? [];
      const total = pageResult.totalCount ?? 0;
      // 이 페이지에 항목이 있어야 하는데 비면 호출 한도로 가려진 것이다. 그 목록은 캐시하지 않는다.
      if (total > 0 && rows.length === 0 && page * size < total) {
        throw new DoorayCliError(
          "프로젝트 목록이 비어 있는데 totalCount 가 0이 아닙니다. 호출 한도로 결과가 가려진 것으로 보고 멈췄습니다.",
          EXIT_RATE_LIMITED,
        );
      }
      return pageResult;
    });
    const rows = res.result ?? [];
    if (rows.length === 0) break;
    for (const p of rows) {
      all.push({
        id: p.id,
        code: p.code,
        wikiId: p.wiki?.id ?? undefined,
      });
    }
    if (all.length >= res.totalCount) break;
    page++;
  }

  return all;
}

export async function ensureProjects(client: ProjectClient, pace?: ApiPace): Promise<CachedProject[]> {
  const entry = await getProjects();
  if (entry && !isExpired(entry.updatedAt, PROJECTS_TTL_MS)) {
    return entry.data;
  }
  const items = await fetchAllProjects(client, undefined, pace);
  await setProjects(items);
  return items;
}

export async function ensurePrivateProjects(client: ProjectClient, pace?: ApiPace): Promise<CachedProject[]> {
  const entry = await getPrivateProjects();
  if (entry && !isExpired(entry.updatedAt, PROJECTS_TTL_MS)) {
    return entry.data;
  }
  const items = await fetchAllProjects(client, { type: "private" }, pace);
  await setPrivateProjects(items);
  return items;
}

export async function buildProjectCodeMap(client: ProjectClient): Promise<Map<string, string>> {
  const map = new Map<string, string>();

  const projects = await ensureProjects(client);
  for (const p of projects) {
    map.set(p.id, p.code);
  }

  const privateCached = await getPrivateProjects();
  if (privateCached && !isExpired(privateCached.updatedAt, PROJECTS_TTL_MS)) {
    for (const p of privateCached.data) {
      map.set(p.id, p.code);
    }
  }

  return map;
}

export async function resolveProject(
  client: ProjectClient,
  input: string,
  { useCache = true }: { useCache?: boolean } = {},
): Promise<string> {
  // 1. numeric 15+자리 — cache 우회 (ADR-030, Issue #78)
  // 기본 프로젝트 목록에 없는 프로젝트도 projectId 만 있으면 후속 API 호출 가능.
  // 권한 검증은 후속 호출의 4xx 에 위임.
  if (PROJECT_ID_RE.test(input)) {
    return input;
  }

  // 2. cache 매칭 (기존 흐름)
  const projects = useCache ? await ensureProjects(client) : await fetchAllProjects(client);
  const match = projects.find((p) => p.code === input || p.id === input);
  if (match) return match.id;

  // private 프로젝트는 별도 목록에만 있다. 캐시가 없거나 기간이 지났으면 받아서 채운다 (ADR-054).
  const privateProjects = useCache ? await ensurePrivateProjects(client) : await fetchAllProjects(client, { type: "private" });
  const privateMatch = privateProjects.find((p) => p.code === input || p.id === input);
  if (privateMatch) return privateMatch.id;

  throw new DoorayCliError(
    `프로젝트를 찾을 수 없습니다: ${input}\n  목록에 없는 프로젝트는 projectId 를 직접 넣으면 됩니다 (15자리 이상 숫자)`,
    EXIT_PARAM_ERROR,
  );
}
