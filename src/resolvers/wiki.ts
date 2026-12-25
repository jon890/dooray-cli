import type { ProjectClient } from "@/api/project/types.js";
import type { WikiClient } from "@/api/wiki/types.js";
import type { Wiki } from "@/api/wiki/types.js";
import { getProjects, getPrivateProjects, getWikis, setWikis, isExpired } from "../cache/store.js";
import { WIKIS_TTL_MS, type CachedProject, type CachedWiki } from "../cache/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR, EXIT_API_ERROR } from "../utils/exit-codes.js";
import { resolveProject, ensurePrivateProjects, PROJECT_ID_RE } from "./project.js";

export async function fetchAllWikis(client: ProjectClient & WikiClient): Promise<Wiki[]> {
  const all: Wiki[] = [];
  let page = 0;
  const size = 100;

  while (true) {
    const res = await client.getWikis({ page, size });
    if (res.result.length === 0) break;
    all.push(...res.result);
    if (all.length >= res.totalCount) break;
    page++;
  }

  return all;
}

export function filterWikisByName(wikis: Wiki[], keyword: string): Wiki[] {
  if (keyword === "") return wikis;
  const lowerKeyword = keyword.toLowerCase();
  return wikis.filter((w) => w.name.toLowerCase().includes(lowerKeyword));
}

export async function resolveWiki(
  client: ProjectClient & WikiClient,
  projectCode: string,
): Promise<string> {
  // resolveProject 가 공용 목록을 채우고, 거기서 못 찾으면 private 목록도 채운다.
  // 공용 캐시만 보면 개인 프로젝트는 위키가 있어도 "위키가 없습니다" 로 끝난다.
  const projectId = await resolveProject(client, projectCode);

  const matches = (p: CachedProject) =>
    p.id === projectId || p.code === projectCode || p.id === projectCode;

  const publicEntry = await getProjects();
  const privateEntry = await getPrivateProjects();
  let project = [...(publicEntry?.data ?? []), ...(privateEntry?.data ?? [])].find(matches);

  // 입력이 15자리 이상 numeric 이면 resolveProject 가 캐시를 거치지 않고 그대로 돌려준다.
  // 그 경로에서는 private 캐시가 비어 있을 수 있으므로 여기서 받아 채우고 다시 찾는다.
  // 이 함수가 wikiId 를 직접 받게 하지 않는다. 15자리 이상 숫자가 projectId 인지 wikiId 인지 가릴 수 없다.
  if (!project) {
    project = (await ensurePrivateProjects(client)).find(matches);
  }

  if (!project?.wikiId) {
    // 위키 본문 링크의 orgId 를 project 자리에 넣는 실수가 여기로 온다. 그 링크에는 wikiId 가 없어
    // `--url` 입력으로도 받을 수 없으므로 안내로 알린다.
    const orgIdHint = PROJECT_ID_RE.test(projectCode)
      ? "\n  위키 본문의 페이지 링크는 dooray://<orgId>/pages/<pageId> 형태이고, 앞 숫자는 orgId 입니다.\n" +
        "  orgId 는 project 도 위키 ID 도 아니므로 project 자리에 넣을 수 없습니다.\n" +
        "  그 링크의 뒤 숫자가 페이지 ID 이므로 project 없이 조회할 수 있습니다:\n" +
        "    dooray wiki page get --id <페이지 ID>"
      : "";
    throw new DoorayCliError(
      `프로젝트에 위키가 없습니다: ${projectCode}${orgIdHint}`,
      EXIT_PARAM_ERROR,
    );
  }

  return project.wikiId;
}

/**
 * 위키 이동의 대상 위키. 프로젝트 id 꼴이면 그대로 wikiId 로 쓰고, 아니면 프로젝트 코드로 풀어 wikiId 를 얻는다.
 */
export async function resolveTargetWikiId(
  client: ProjectClient & WikiClient,
  input: string,
): Promise<string> {
  return PROJECT_ID_RE.test(input) ? input : resolveWiki(client, input);
}

export async function resolveWikiHomePageId(
  client: ProjectClient & WikiClient,
  wikiId: string,
): Promise<string> {
  const cached = await getWikis();
  const fresh = cached && !isExpired(cached.updatedAt, WIKIS_TTL_MS);

  let wikis: CachedWiki[];
  if (fresh) {
    wikis = cached.data;
  } else {
    const all = await fetchAllWikis(client);
    wikis = all.map((w) => ({
      id: w.id,
      projectId: w.project.id,
      name: w.name,
      homePageId: w.home.pageId,
    }));
    await setWikis(wikis);
  }

  const wiki = wikis.find((w) => w.id === wikiId);
  if (!wiki?.homePageId) {
    throw new DoorayCliError(
      `위키의 home 페이지를 찾을 수 없습니다 (wikiId: ${wikiId})`,
      EXIT_API_ERROR,
    );
  }
  return wiki.homePageId;
}
