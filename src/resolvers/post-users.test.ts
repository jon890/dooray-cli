import { describe, it, expect } from "vitest";
import { parseUserSpec, mergeUsers, matchEditedUsers } from "./post-users.js";
import type { CreatePostUser } from "@/api/post/types.js";

describe("parseUserSpec", () => {
  it("멤버 id 들을 type:member 객체로 변환", () => {
    expect(parseUserSpec(["m1", "m2"], [])).toEqual([
      { type: "member", member: { organizationMemberId: "m1" } },
      { type: "member", member: { organizationMemberId: "m2" } },
    ]);
  });
  it("그룹 id 들을 type:group + projectMemberGroupId 로 변환", () => {
    expect(parseUserSpec([], ["g1"])).toEqual([
      { type: "group", group: { projectMemberGroupId: "g1", members: [] } },
    ]);
  });
  it("멤버 + 그룹 동시 — 멤버 먼저, 그룹 다음", () => {
    const out = parseUserSpec(["m1"], ["g1"]);
    expect(out[0]?.type).toBe("member");
    expect(out[1]?.type).toBe("group");
  });
});

describe("mergeUsers", () => {
  it("clear=false — 기존 + 신규 append, dedupe", () => {
    const existing: CreatePostUser[] = [{ type: "member", member: { organizationMemberId: "m1" } }];
    const additions: CreatePostUser[] = [
      { type: "member", member: { organizationMemberId: "m1" } }, // 중복
      { type: "member", member: { organizationMemberId: "m2" } },
    ];
    expect(mergeUsers(existing, additions, false)).toEqual([
      { type: "member", member: { organizationMemberId: "m1" } },
      { type: "member", member: { organizationMemberId: "m2" } },
    ]);
  });
  it("clear=true — 기존 무시, 신규만", () => {
    const existing: CreatePostUser[] = [{ type: "member", member: { organizationMemberId: "m1" } }];
    const additions: CreatePostUser[] = [{ type: "member", member: { organizationMemberId: "m2" } }];
    expect(mergeUsers(existing, additions, true)).toEqual(additions);
  });
  it("group dedupe — projectMemberGroupId 기준", () => {
    const existing: CreatePostUser[] = [{ type: "group", group: { projectMemberGroupId: "g1", members: [] } }];
    const additions: CreatePostUser[] = [{ type: "group", group: { projectMemberGroupId: "g1", members: [] } }];
    expect(mergeUsers(existing, additions, false).length).toBe(1);
  });
  it("emailUser dedupe — emailAddress 기준", () => {
    const existing: CreatePostUser[] = [{ type: "emailUser", emailUser: { emailAddress: "a@example.com", name: "A" } }];
    const additions: CreatePostUser[] = [{ type: "emailUser", emailUser: { emailAddress: "a@example.com", name: "A2" } }];
    expect(mergeUsers(existing, additions, false).length).toBe(1);
  });
});

describe("matchEditedUsers", () => {
  const user = (id: string): CreatePostUser => ({ type: "member", member: { organizationMemberId: id } });
  const group: CreatePostUser = { type: "group", group: { projectMemberGroupId: "g1", members: [] } };
  const hong = { label: "홍길동", user: user("m1") };
  const otherHong = { label: "홍길동", user: user("m2") };

  it("편집기에 없던 참여자는 줄이 하나도 남지 않아도 남긴다", () => {
    expect(matchEditedUsers([{ label: null, user: group }, hong], [])).toEqual({ kept: [group], added: [] });
  });
  it("줄 순서를 바꿔도 기존 순서를 지키고 맞지 않는 줄만 새로 찾는다", () => {
    const kim = { label: "김철수", user: user("m3") };
    expect(matchEditedUsers([hong, kim], ["김철수", "이영희", "홍길동"])).toEqual({
      kept: [hong.user, kim.user],
      added: ["이영희"],
    });
  });
  it("동명이인 두 줄이 모두 남으면 두 사람을 남긴다", () => {
    expect(matchEditedUsers([hong, otherHong], ["홍길동", "홍길동"])).toEqual({
      kept: [hong.user, otherHong.user],
      added: [],
    });
  });
  it("동명이인 가운데 한 줄만 남으면 멈춘다", () => {
    expect(() => matchEditedUsers([hong, otherHong], ["홍길동"])).toThrow(/누구를 지웠는지/);
  });
  it("같은 사람이 두 번 실려 있던 줄을 하나 지우면 한 번만 남긴다", () => {
    expect(matchEditedUsers([hong, hong], ["홍길동"])).toEqual({ kept: [hong.user], added: [] });
  });
});
