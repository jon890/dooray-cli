import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatLocalIso, parseLinkExpire, parseLinkScope } from "./link-options.js";

// 만료 시각은 로컬 오프셋을 쓴다. 실행 머신의 시간대와 상관없이 같은 값을 보려고 고정한다.
const originalTz = process.env.TZ;
beforeAll(() => { process.env.TZ = "Asia/Seoul"; });
afterAll(() => { process.env.TZ = originalTz; });

const now = () => new Date("2026-12-12T10:30:00+09:00");

describe("parseLinkScope", () => {
  it.each([
    ["member", "member"],
    ["guest", "memberAndGuest"],
    ["external", "memberAndGuestAndExternal"],
  ])("짧은 범위 %s 를 공식 값 %s 로 바꾼다", (value, expected) => {
    expect(parseLinkScope(value)).toBe(expected);
  });

  it.each(["all", "memberAndGuest", "", "toString"])("모르는 범위 '%s' 는 종료 코드 3 이다", (value) => {
    expect(() => parseLinkScope(value)).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});

describe("parseLinkExpire", () => {
  it("7d 는 지금부터 7일 뒤 같은 시각을 오프셋과 함께 낸다", () => {
    expect(parseLinkExpire("7d", now())).toBe("2026-12-19T10:30:00+09:00");
  });

  it("날짜는 그날 로컬 23:59:59 에 만료한다", () => {
    expect(parseLinkExpire("2026-12-31", now())).toBe("2026-12-31T23:59:59+09:00");
  });

  it("오늘 날짜는 받는다", () => {
    expect(parseLinkExpire("2026-12-12", now())).toBe("2026-12-12T23:59:59+09:00");
  });

  it.each(["0d", "2026-12-11", "2026-02-30", "7", "7w", "-1d", "2026/12/31"])("받지 않는 만료 '%s' 는 종료 코드 3 이다", (value) => {
    expect(() => parseLinkExpire(value, now())).toThrow(expect.objectContaining({ exitCode: 3 }));
  });
});

describe("formatLocalIso", () => {
  it("UTC 시각을 로컬 오프셋이 붙은 ISO 8601 로 쓴다", () => {
    expect(formatLocalIso(new Date("2026-01-01T00:00:00Z"))).toBe("2026-01-01T09:00:00+09:00");
  });
});
