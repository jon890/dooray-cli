/**
 * 사람별 공유의 현재 목록과 요청으로 다음 목록과 바뀐 것을 계산한다. 호출하지 않는 순수 함수다.
 * 규칙의 원본은 docs/features/drive-share/spec.md 의 REQ3, REQ4 와 설계 문서다.
 */
import type { DriveShareEntry, DriveShareUsers } from "@/api/drive/types.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

export type ShareRole = "editor" | "viewer";

/** 웹 목록의 칸. 편집 가능은 `to`, 보기만 가능은 `cc` 다. */
const SLOT = { editor: "to", viewer: "cc" } as const;

export type ShareChange =
  | { kind: "added"; id: string; role: ShareRole }
  | { kind: "moved"; id: string; from: ShareRole; role: ShareRole }
  | { kind: "removed"; id: string; from: ShareRole };

export interface SharePlan {
  users: DriveShareUsers;
  changes: ShareChange[];
  /** 같은 권한으로 이미 공유된 사람(add) */
  unchanged: string[];
  /** 공유되지 않은 사람(remove) */
  notShared: string[];
}

export type ShareRequest =
  | { kind: "add"; editors: string[]; viewers: string[] }
  | { kind: "remove"; ids: string[] };

export function shareEntryId(entry: DriveShareEntry): string | undefined {
  return entry.type === "member" || entry.type === undefined ? entry.member?.organizationMemberId : undefined;
}

function memberEntry(id: string): DriveShareEntry {
  return { type: "member", member: { organizationMemberId: id } };
}

function roleOf(users: DriveShareUsers, id: string): ShareRole | undefined {
  if (users.to.some((e) => shareEntryId(e) === id)) return "editor";
  if (users.cc.some((e) => shareEntryId(e) === id)) return "viewer";
  return undefined;
}

function without(entries: DriveShareEntry[], id: string): DriveShareEntry[] {
  return entries.filter((e) => shareEntryId(e) !== id);
}

/** 손대지 않는 원소는 받은 객체 그대로 둔다. 한 사람은 한 칸에만 남는다. */
export function planShareChange(current: DriveShareUsers, request: ShareRequest): SharePlan {
  let users: DriveShareUsers = { to: [...current.to], cc: [...current.cc] };
  const changes: ShareChange[] = [];
  const unchanged: string[] = [];
  const notShared: string[] = [];

  if (request.kind === "remove") {
    for (const id of new Set(request.ids)) {
      const from = roleOf(users, id);
      if (!from) { notShared.push(id); continue; }
      users = { to: without(users.to, id), cc: without(users.cc, id) };
      changes.push({ kind: "removed", id, from });
    }
    return { users, changes, unchanged, notShared };
  }

  const editors = new Set(request.editors);
  const viewers = new Set(request.viewers);
  const both = [...editors].filter((id) => viewers.has(id));
  if (both.length) {
    throw new DoorayCliError(`같은 사람을 --editor 와 --viewer 에 함께 줄 수 없습니다: ${both.join(", ")}`, EXIT_PARAM_ERROR);
  }
  const wanted: [string, ShareRole][] = [...[...editors].map((id): [string, ShareRole] => [id, "editor"]), ...[...viewers].map((id): [string, ShareRole] => [id, "viewer"])];
  for (const [id, role] of wanted) {
    const slot = SLOT[role];
    const other = SLOT[role === "editor" ? "viewer" : "editor"];
    const inSlot = users[slot].some((e) => shareEntryId(e) === id);
    const inOther = users[other].some((e) => shareEntryId(e) === id);
    if (inSlot && !inOther) { unchanged.push(id); continue; }
    users = { ...users, [other]: without(users[other], id) };
    if (inSlot) {
      // 서버 데이터에 두 칸 모두 있었다. 요청한 칸만 남긴다.
      changes.push({ kind: "moved", id, from: role === "editor" ? "viewer" : "editor", role });
      continue;
    }
    users = { ...users, [slot]: [...users[slot], memberEntry(id)] };
    changes.push(inOther ? { kind: "moved", id, from: role === "editor" ? "viewer" : "editor", role } : { kind: "added", id, role });
  }
  return { users, changes, unchanged, notShared };
}
