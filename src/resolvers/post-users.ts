import type { MemberClient } from "@/api/member/types.js";
import type { ProjectClient } from "@/api/project/types.js";
import type { PostUser } from "@/api/common/types.js";
import type { CreatePostUser } from "@/api/post/types.js";
import { resolveMember } from "./member.js";
import { resolveMemberGroup } from "./member-group.js";
import { DoorayCliError } from "../utils/errors.js";
import { sanitizeForTerminal } from "../utils/sanitize.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "../utils/exit-codes.js";

/**
 * 어느 이름에서 실패했는지 접두사를 붙이되 종료 코드는 원래 오류의 것을 이어받는다.
 * 인증 실패(2)나 입력 오류(3)가 1 로 바뀌면 호출하는 스크립트가 원인을 구분하지 못한다.
 */
export function wrapLookupError(prefix: string, err: unknown): DoorayCliError {
  const msg = err instanceof Error ? err.message : String(err);
  const exitCode = err instanceof DoorayCliError ? err.exitCode : EXIT_API_ERROR;
  return new DoorayCliError(`${prefix}: ${msg}`, exitCode, { cause: err });
}

// PURE — member-id 와 group-id 의 sync 변환. mock 없이 단위 테스트.
export function parseUserSpec(
  memberIds: string[],
  groupIds: string[],
): CreatePostUser[] {
  const users: CreatePostUser[] = [];
  for (const id of memberIds) {
    users.push({ type: "member", member: { organizationMemberId: id } });
  }
  for (const gid of groupIds) {
    users.push({ type: "group", group: { projectMemberGroupId: gid, members: [] } });
  }
  return users;
}

// PURE — 조회한 참여자를 수정 요청에 다시 실을 모양으로 바꾼다.
export function toRequestUser(user: PostUser): CreatePostUser {
  return {
    type: user.type,
    member: user.member,
    emailUser: user.emailUser,
    group: user.group,
  };
}

/**
 * 편집기에서 돌아온 줄을 기존 참여자에 맞춘다. `label` 이 null 인 참여자는 편집기에 없었으므로 남긴다.
 * `kept` 는 기존 순서를 지키고, `added` 는 어느 참여자에도 맞지 않아 새로 찾아야 하는 줄이다.
 *
 * 같은 글로 보이는 다른 사람(동명이인) 가운데 일부만 지우면 누구를 지웠는지 알 수 없어 멈춘다.
 */
export function matchEditedUsers(
  current: { label: string | null; user: CreatePostUser }[],
  edited: string[],
): { kept: CreatePostUser[]; added: string[] } {
  const added = [...edited];
  const removed = new Set<string>();
  const keptByLabel = new Map<string, Set<string | null>>();
  const kept: CreatePostUser[] = [];
  for (const { label, user } of current) {
    if (label === null) {
      kept.push(user);
      continue;
    }
    const index = added.indexOf(label);
    if (index === -1) {
      removed.add(label);
      continue;
    }
    added.splice(index, 1);
    kept.push(user);
    keptByLabel.set(label, (keptByLabel.get(label) ?? new Set()).add(userKey(user)));
  }
  for (const { label, user } of current) {
    if (label === null || !removed.has(label)) continue;
    const keys = keptByLabel.get(label);
    if (keys && !keys.has(userKey(user))) {
      throw new DoorayCliError(
        `"${sanitizeForTerminal(label)}" 로 보이는 참여자가 여럿이라 누구를 지웠는지 알 수 없어 수정하지 않았습니다. ` +
          "--to-clear, --cc-clear 로 비운 뒤 남길 사람은 --to, --cc 에 memberId 로, 그룹은 --to-group, --cc-group 으로 다시 지정하세요.",
        EXIT_PARAM_ERROR,
      );
    }
  }
  return { kept, added };
}

// PURE — 기존 users 와 신규 users 병합. clear 면 existing 무시. dedupe:
//   - member: organizationMemberId
//   - group: projectMemberGroupId
//   - emailUser: emailAddress (보존)
export function mergeUsers(
  existing: CreatePostUser[],
  additions: CreatePostUser[],
  clear: boolean,
): CreatePostUser[] {
  const base = clear ? [] : existing;
  const seen = new Set<string>();
  const result: CreatePostUser[] = [];
  for (const u of [...base, ...additions]) {
    const key = userKey(u);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    result.push(u);
  }
  return result;
}

function userKey(u: CreatePostUser): string | null {
  if (u.member?.organizationMemberId) return `m:${u.member.organizationMemberId}`;
  if (u.group?.projectMemberGroupId) return `g:${u.group.projectMemberGroupId}`;
  if (u.emailUser?.emailAddress) return `e:${u.emailUser.emailAddress}`;
  return null;
}

// ASYNC — 이름/코드 입력을 resolveMember / resolveMemberGroup 으로 id 변환 후 parseUserSpec 호출.
export async function resolveUserAdditions(
  client: MemberClient & ProjectClient,
  projectId: string,
  names: string[],
  groupCodes: string[],
): Promise<CreatePostUser[]> {
  const memberIds = await Promise.all(
    names.map((n) =>
      resolveMember(client, projectId, n).catch((err: unknown) => {
        throw wrapLookupError(`멤버 '${n}' 조회 실패`, err);
      }),
    ),
  );
  const groups = await Promise.all(
    groupCodes.map((c) =>
      resolveMemberGroup(client, projectId, c, { allowUnlistedId: true }).catch((err: unknown) => {
        throw wrapLookupError(`그룹 '${c}' 조회 실패`, err);
      }),
    ),
  );
  const groupIds = groups.map((g) => g.id);
  return parseUserSpec(memberIds, groupIds);
}
