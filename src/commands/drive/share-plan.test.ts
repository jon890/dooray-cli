import { describe, expect, it } from "vitest";
import type { DriveShareUsers } from "@/api/drive/types.js";
import { planShareChange } from "./share-plan.js";

const m = (id: string) => ({ type: "member", member: { organizationMemberId: id } });
const users = (to: string[], cc: string[]): DriveShareUsers => ({ to: to.map(m), cc: cc.map(m) });

describe("planShareChange", () => {
  it("새 사람을 보기와 편집 칸에 넣고 기존 대상은 그대로 둔다", () => {
    const plan = planShareChange(users(["a"], []), { kind: "add", editors: ["b"], viewers: ["c"] });
    expect(plan.users).toEqual(users(["a", "b"], ["c"]));
    expect(plan.changes).toEqual([{ kind: "added", id: "b", role: "editor" }, { kind: "added", id: "c", role: "viewer" }]);
  });

  it("보기로 공유된 사람을 편집으로 넣으면 편집 칸으로 옮기고 한 칸에만 남긴다", () => {
    const plan = planShareChange(users([], ["a"]), { kind: "add", editors: ["a"], viewers: [] });
    expect(plan.users).toEqual(users(["a"], []));
    expect(plan.changes).toEqual([{ kind: "moved", id: "a", from: "viewer", role: "editor" }]);
  });

  it("같은 권한으로 다시 넣으면 바꾸지 않고 이미 공유됨으로 남긴다", () => {
    const plan = planShareChange(users([], ["a"]), { kind: "add", editors: [], viewers: ["a", "a"] });
    expect(plan.changes).toEqual([]);
    expect(plan.unchanged).toEqual(["a"]);
    expect(plan.users).toEqual(users([], ["a"]));
  });

  it("서로 다른 입력이 같은 사람으로 풀려 두 칸에 오면 종료 코드 3으로 막는다", () => {
    expect(() => planShareChange(users([], []), { kind: "add", editors: ["a"], viewers: ["a"] })).toThrow(expect.objectContaining({ exitCode: 3 }));
  });

  it("서버 데이터에 두 칸 모두 있던 사람은 요청한 칸 하나만 남긴다", () => {
    const plan = planShareChange(users(["a"], ["a"]), { kind: "add", editors: [], viewers: ["a"] });
    expect(plan.users).toEqual(users([], ["a"]));
    expect(plan.changes).toEqual([{ kind: "moved", id: "a", from: "editor", role: "viewer" }]);
  });

  it("공유를 해제하면 그 사람만 빠지고 다른 사람은 그대로다", () => {
    const plan = planShareChange(users(["a"], ["b", "c"]), { kind: "remove", ids: ["b"] });
    expect(plan.users).toEqual(users(["a"], ["c"]));
    expect(plan.changes).toEqual([{ kind: "removed", id: "b", from: "viewer" }]);
  });

  it("공유되지 않은 사람을 빼면 바꾸지 않고 공유되지 않음으로 남긴다", () => {
    const plan = planShareChange(users(["a"], []), { kind: "remove", ids: ["z"] });
    expect(plan.changes).toEqual([]);
    expect(plan.notShared).toEqual(["z"]);
  });

  it("사람이 아닌 원소는 받은 객체 그대로 다시 보낸다", () => {
    const group = { type: "group", group: { id: "g" } };
    const plan = planShareChange({ to: [group], cc: [] }, { kind: "add", editors: [], viewers: ["a"] });
    expect(plan.users.to[0]).toBe(group);
  });
});
