import { describe, expect, it } from "vitest";
import { computeRetryDelay, parseRetryAfter } from "./retry-delay.js";

describe("parseRetryAfter", () => {
  it("초와 HTTP 날짜를 밀리초로 읽고 빈 값과 깨진 값은 모른다", () => {
    expect(parseRetryAfter(new Headers({ "retry-after": "2" }))).toBe(2000);
    expect(parseRetryAfter(new Headers({ "retry-after": "0" }))).toBe(0);
    expect(parseRetryAfter(new Headers({ "retry-after": "1.5" }))).toBe(1500);
    const now = Date.parse("2026-09-01T00:00:00Z");
    expect(parseRetryAfter(new Headers({ "retry-after": "Tue, 01 Sep 2026 00:00:03 GMT" }), now)).toBe(3000);
    expect(parseRetryAfter(new Headers())).toBeUndefined();
    expect(parseRetryAfter(new Headers({ "retry-after": "soon" }))).toBeUndefined();
    expect(parseRetryAfter(new Headers({ "retry-after": "" }))).toBeUndefined();
  });
});

describe("computeRetryDelay", () => {
  it("Retry-After 에 0~10% 를 더하고 상한을 넘지 않는다", () => {
    expect(computeRetryDelay({ attempt: 1, retryAfterMs: 0, random: () => 0 })).toBe(0);
    expect(computeRetryDelay({ attempt: 1, retryAfterMs: 1000, random: () => 0 })).toBe(1000);
    expect(computeRetryDelay({ attempt: 1, retryAfterMs: 1000, random: () => 1 })).toBe(1100);
    expect(computeRetryDelay({ attempt: 1, retryAfterMs: 12_000, random: () => 0, capMs: 8000 })).toBe(12_000);
    expect(computeRetryDelay({ attempt: 1, retryAfterMs: 20_000, random: () => 0 })).toBe(15_000);
  });

  it("헤더가 없으면 400ms 부터 두 배씩 늘리고 가운데 난수면 지터가 0이다", () => {
    expect(computeRetryDelay({ attempt: 1, random: () => 0.5 })).toBe(400);
    expect(computeRetryDelay({ attempt: 2, random: () => 0.5 })).toBe(800);
    expect(computeRetryDelay({ attempt: 3, random: () => 0 })).toBe(1200);
    expect(computeRetryDelay({ attempt: 1, random: () => 1 })).toBe(500);
    expect(computeRetryDelay({ attempt: 8, random: () => 0.5, capMs: 8000 })).toBe(8000);
  });
});
