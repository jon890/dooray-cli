import type { ProjectClient } from "../api/project/types.js";
import type { CachedTag } from "../cache/types.js";
import { getTags, setTags, isExpired } from "../cache/store.js";
import { TAGS_TTL_MS, RESOLVER_FETCH_PAGE_SIZE } from "../cache/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../utils/exit-codes.js";
import { matchByName } from "./match.js";

async function fetchAllTags(client: ProjectClient, projectId: string): Promise<CachedTag[]> {
  const all: CachedTag[] = [];
  let page = 0;
  const size = RESOLVER_FETCH_PAGE_SIZE;
  while (true) {
    const res = await client.getProjectTags(projectId, { page, size });
    for (const t of res.result) {
      all.push({
        id: t.id,
        name: t.name ?? "",
        color: t.color ?? "",
        groupId: t.tagGroup?.id ?? null,
        groupName: t.tagGroup?.name ?? null,
        groupMandatory: t.tagGroup?.mandatory ?? false,
        groupSelectOne: t.tagGroup?.selectOne ?? false,
      });
    }
    const total = res.totalCount ?? all.length;
    if (all.length >= total) break;
    page++;
  }
  return all;
}

export async function ensureTags(client: ProjectClient, projectId: string): Promise<CachedTag[]> {
  const entry = await getTags(projectId);
  if (entry && !isExpired(entry.updatedAt, TAGS_TTL_MS)) return entry.data;
  const items = await fetchAllTags(client, projectId);
  await setTags(projectId, items);
  return items;
}

export interface TagNameResult {
  tags: { id: string; name?: string }[];
  missing: string[];
}

/**
 * 업무 응답의 태그에 프로젝트 태그 캐시의 이름을 붙인다. 찾지 못한 id 는 missing 에 담는다.
 *
 * 찾지 못했을 때 던지지 않는 이유는 호출부마다 처리가 갈리기 때문이다.
 * 일반 출력은 `(이름 없음)` 으로 내고 끝내지만 `--with-tag-names` 는 실패로 끝낸다.
 */
export async function attachTagNames(
  client: ProjectClient,
  projectId: string,
  tags: ReadonlyArray<{ id: string; name?: string }>,
): Promise<TagNameResult> {
  // 태그가 없는 업무마다 목록을 받으면 왕복이 낭비된다.
  if (tags.length === 0) return { tags: [], missing: [] };

  const all = await ensureTags(client, projectId);
  const byId = new Map(all.map((t) => [t.id, t.name]));

  const missing: string[] = [];
  const result = tags.map((tag) => {
    // 서버가 이름을 내려주면 그쪽이 맞다. 덮어쓰지 않는다.
    if (tag.name) return { ...tag };
    // fetchAllTags 가 `t.name ?? ""` 로 채우므로 빈 문자열이 "이름이 없다" 는 뜻이다.
    const name = byId.get(tag.id);
    if (!name) {
      missing.push(tag.id);
      return { ...tag };
    }
    return { ...tag, name };
  });

  return { tags: result, missing };
}

/** 누락 그룹별 후보 태그 추출 헬퍼 */
function buildMandatoryHint(allTags: CachedTag[], missingGroupIds: string[]): string {
  const lines: string[] = [];
  for (const groupId of missingGroupIds) {
    const groupTags = allTags.filter((t) => t.groupId === groupId);
    const groupName = groupTags[0]?.groupName ?? groupId;
    const candidates = groupTags.map((t) => t.name).join(", ");
    lines.push(`  - "${groupName}": ${candidates || "(태그 없음)"}`);
  }
  return lines.join("\n");
}

/**
 * 태그 입력 없이 post create 시 mandatory 그룹 존재 여부를 사전 검증.
 * mandatory 그룹이 있으면 후보 태그를 포함한 에러를 throw.
 *
 * 서버의 `USER_INVALID_TAG_MANDATORY_PREFIX` 오류는 어느 그룹이 빠졌는지 알려 주지 않아
 * CLI 가 먼저 검사하고 그룹과 후보를 보여 준다.
 */
export async function validateMandatoryTags(
  client: ProjectClient,
  projectId: string,
): Promise<void> {
  const allTags = await ensureTags(client, projectId);
  const missingGroupIds: string[] = [];
  const seen = new Set<string>();
  for (const t of allTags) {
    if (t.groupMandatory && t.groupId && !seen.has(t.groupId)) {
      seen.add(t.groupId);
      missingGroupIds.push(t.groupId);
    }
  }
  if (missingGroupIds.length === 0) return;
  throw new DoorayCliError(
    `필수 태그 그룹이 누락되었습니다 (그룹당 1개 이상 필요):\n` +
      buildMandatoryHint(allTags, missingGroupIds) +
      `\n\n다시 시도: --tag "<그룹>: <후보>" 형식으로 추가`,
    EXIT_PARAM_ERROR,
  );
}

/**
 * 입력된 태그 이름들을 CachedTag로 lookup하고 mandatory/selectOne 정책을 검증.
 * 반환값은 tagIds (post create body용).
 *
 * 이름으로만 찾고 ID 직접 입력은 받지 않는다. 자릿수로 ID 인지 추측하는 분기도 두지 않는다.
 * ID 형식이 바뀌면 깨지고, ID 를 직접 쓰는 흐름은 거의 없다.
 */
export async function resolveTags(
  client: ProjectClient,
  projectId: string,
  inputs: string[],
): Promise<string[]> {
  const allTags = await ensureTags(client, projectId);

  // 1. 각 input → CachedTag (matchByName 사용, 모호시 에러)
  const selected: CachedTag[] = inputs.map((input) =>
    matchByName(
      allTags,
      input,
      "태그",
      (t) => (t.groupName ? `${t.groupName} / ${t.name} (${t.id})` : `${t.name} (${t.id})`),
    ),
  );

  // 2. mandatory 그룹 충족 검증
  const mandatoryGroups = new Map<string, string>(); // groupId -> groupName
  for (const t of allTags) {
    if (t.groupMandatory && t.groupId) mandatoryGroups.set(t.groupId, t.groupName ?? t.groupId);
  }
  const coveredGroups = new Set(selected.map((t) => t.groupId).filter((g): g is string => !!g));
  const missingIds: string[] = [];
  for (const [gid] of mandatoryGroups) {
    if (!coveredGroups.has(gid)) missingIds.push(gid);
  }
  if (missingIds.length > 0) {
    throw new DoorayCliError(
      `필수 태그 그룹이 누락되었습니다 (그룹당 1개 이상 필요):\n` +
        buildMandatoryHint(allTags, missingIds),
      EXIT_PARAM_ERROR,
    );
  }

  // 3. selectOne 그룹에 2개 이상 선택 시 에러
  const selectOneGroups = new Map<string, { name: string; tags: string[] }>();
  for (const t of selected) {
    if (!t.groupSelectOne || !t.groupId) continue;
    const entry = selectOneGroups.get(t.groupId) ?? { name: t.groupName ?? t.groupId, tags: [] };
    entry.tags.push(t.name);
    selectOneGroups.set(t.groupId, entry);
  }
  const violators: string[] = [];
  for (const [, info] of selectOneGroups) {
    if (info.tags.length > 1) {
      violators.push(`${info.name} (선택: ${info.tags.join(", ")})`);
    }
  }
  if (violators.length > 0) {
    throw new DoorayCliError(
      `다음 태그 그룹은 1개만 선택 가능합니다:\n` +
        violators.map((v) => `  - ${v}`).join("\n"),
      EXIT_PARAM_ERROR,
    );
  }

  return selected.map((t) => t.id);
}

/**
 * 입력된 이름들을 tagIds 로 변환만 (mandatory 검증 skip).
 * `--tag-remove` / `--tag` 같이 머지 전 단계의 name lookup 에 사용.
 * `resolveTags` 와 달리 mandatory 그룹 충족 검사 안 함.
 */
export async function lookupTagIds(
  client: ProjectClient,
  projectId: string,
  names: string[],
): Promise<string[]> {
  if (names.length === 0) return [];
  const tags = await ensureTags(client, projectId);
  return names.map((n) =>
    matchByName(
      tags,
      n,
      "태그",
      (t) => (t.groupName ? `${t.groupName} / ${t.name} (${t.id})` : `${t.name} (${t.id})`),
      // 이름을 찾지 못하면 후보 다섯 줄만 나온다. 전체 목록을 보는 방법을 함께 알린다.
      { helpHint: "dooray project tags <project>" },
    ).id
  );
}

/**
 * 머지된 최종 tagIds 가 프로젝트의 mandatory 그룹을 모두 커버하는지 검증.
 * `--tag` 류 옵션 적용 후 최종 결과 검사용.
 * `validateMandatoryTags` 가 "tag 입력 없이 mandatory 그룹 있으면 throw" 인 반면,
 * 이 함수는 selectedTagIds 가 모든 mandatory 그룹의 ID 중 하나씩을 포함하는지 검사.
 */
export async function validateMandatoryCoverage(
  client: ProjectClient,
  projectId: string,
  selectedTagIds: string[],
): Promise<void> {
  const tags = await ensureTags(client, projectId);
  const selectedSet = new Set(selectedTagIds);
  const mandatoryGroups = new Map<string, { groupName: string; tagsInGroup: CachedTag[] }>();
  for (const t of tags) {
    if (!t.groupMandatory || !t.groupId) continue;
    let group = mandatoryGroups.get(t.groupId);
    if (!group) {
      group = { groupName: t.groupName ?? `그룹 ${t.groupId}`, tagsInGroup: [] };
      mandatoryGroups.set(t.groupId, group);
    }
    group.tagsInGroup.push(t);
  }
  for (const [, info] of mandatoryGroups) {
    const covered = info.tagsInGroup.some((t) => selectedSet.has(t.id));
    if (!covered) {
      const candidates = info.tagsInGroup.map((t) => `${t.name} (${t.id})`).join(", ");
      throw new DoorayCliError(
        `필수 태그 그룹 "${info.groupName}" 에서 최소 1개 선택 필요\n후보: ${candidates}`,
        EXIT_PARAM_ERROR,
      );
    }
  }

  // selectOne 그룹 검증 (resolveTags 와 동등 정책 — post create/edit 일관성, Issue #66)
  const selectOneGroups = new Map<string, { name: string; tags: string[] }>();
  for (const t of tags) {
    if (!t.groupSelectOne || !t.groupId || !selectedSet.has(t.id)) continue;
    const entry = selectOneGroups.get(t.groupId) ?? { name: t.groupName ?? `그룹 ${t.groupId}`, tags: [] };
    entry.tags.push(t.name);
    selectOneGroups.set(t.groupId, entry);
  }
  const violators: string[] = [];
  for (const [, info] of selectOneGroups) {
    if (info.tags.length > 1) {
      violators.push(`${info.name} (선택: ${info.tags.join(", ")})`);
    }
  }
  if (violators.length > 0) {
    throw new DoorayCliError(
      `다음 태그 그룹은 1개만 선택 가능합니다:\n` +
        violators.map((v) => `  - ${v}`).join("\n"),
      EXIT_PARAM_ERROR,
    );
  }
}

export interface ResolvedTagGroup {
  id: string;
  name: string;
  mandatory: boolean;
  selectOne: boolean;
}

/**
 * 태그 그룹 이름을 groupId 로 바꾼다.
 * 그룹 목록을 주는 API 경로가 없어 태그 목록에서 파생하므로,
 * 태그가 하나도 없는 그룹은 찾을 수 없다.
 */
export async function resolveTagGroup(
  client: ProjectClient,
  projectId: string,
  input: string,
): Promise<ResolvedTagGroup> {
  const name = input.trim();
  if (!name) {
    throw new DoorayCliError("태그 그룹 이름이 비어 있습니다", EXIT_PARAM_ERROR);
  }

  const tags = await ensureTags(client, projectId);
  const groups: ResolvedTagGroup[] = [];
  const seen = new Set<string>();
  for (const t of tags) {
    if (!t.groupId || seen.has(t.groupId)) continue;
    seen.add(t.groupId);
    groups.push({
      id: t.groupId,
      name: t.groupName ?? "",
      mandatory: t.groupMandatory,
      selectOne: t.groupSelectOne,
    });
  }

  if (groups.length === 0) {
    throw new DoorayCliError(
      `이 프로젝트에는 태그 그룹이 없습니다.\n` +
        `그룹은 태그 목록에서 파생하므로 태그가 하나도 없으면 알 수 없습니다.\n` +
        `먼저 태그를 만드세요: dooray project tags create <project> --name "${name}:<태그>"`,
      EXIT_PARAM_ERROR,
    );
  }

  return matchByName(groups, name, "태그 그룹", (g) => `${g.name} (${g.id})`);
}
