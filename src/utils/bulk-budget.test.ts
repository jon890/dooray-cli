import { describe, expect, it } from "vitest";
import { assertListNotHidden, BulkBudget, CallBudgetExceeded, parseBulkLimit } from "./bulk-budget.js";
import { DoorayCliError } from "./errors.js";
import { EXIT_PARAM_ERROR, EXIT_RATE_LIMITED } from "./exit-codes.js";

function clockBudget(options: { delayMs: number; concurrency: number; maxCalls: number; maxRetries?: number }) {
  let now = 0;
  const sleeps: number[] = [];
  const budget = new BulkBudget({
    ...options,
    now: () => now,
    random: () => 0.5,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  });
  return { budget, sleeps, now: () => now };
}

describe("assertListNotHidden", () => {
  it("요청 페이지가 totalCount 밖이면 빈 결과를 한도로 보지 않는다", () => {
    expect(() => assertListNotHidden(3, 0, "업무 목록", { page: 1, size: 20 })).not.toThrow();
    expect(() => assertListNotHidden(20, 0, "업무 목록", { page: 1, size: 20 })).not.toThrow();
    expect(() => assertListNotHidden(21, 0, "업무 목록", { page: 1, size: 20 })).toThrow(DoorayCliError);
    expect(() => assertListNotHidden(3, 0, "업무 목록", { page: 0, size: 20 })).toThrow(DoorayCliError);
    expect(() => assertListNotHidden(0, 0, "업무 목록", { page: 0, size: 20 })).not.toThrow();
  });
});

describe("parseBulkLimit", () => {
  it("기본값과 범위를 지킨다", () => {
    expect(parseBulkLimit({}, { maxCalls: 40 })).toEqual({ delayMs: 250, concurrency: 1, maxCalls: 40 });
    expect(parseBulkLimit({ delay: "0", concurrency: "3", maxCalls: "1" }, { maxCalls: 40 })).toEqual({
      delayMs: 0,
      concurrency: 3,
      maxCalls: 1,
    });
    expect(() => parseBulkLimit({ concurrency: "4" }, { maxCalls: 40 })).toThrow(DoorayCliError);
    expect(() => parseBulkLimit({ delay: "1.5" }, { maxCalls: 40 })).toThrow(
      expect.objectContaining({ exitCode: EXIT_PARAM_ERROR }),
    );
  });
});

describe("BulkBudget", () => {
  it("호출 시작을 간격만큼 벌리고 동시 실행은 상한을 넘지 않는다", async () => {
    const { budget, sleeps } = clockBudget({ delayMs: 100, concurrency: 2, maxCalls: 10 });
    let inFlight = 0;
    let maxInFlight = 0;
    const release: Array<() => void> = [];
    const pending = [0, 1, 2].map(() =>
      budget.run(
        () =>
          new Promise<void>((resolve) => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            release.push(() => {
              inFlight -= 1;
              resolve();
            });
          }),
      ),
    );
    for (let i = 0; i < 20 && release.length < 2; i += 1) await Promise.resolve();
    expect(release).toHaveLength(2);
    expect(maxInFlight).toBe(2);
    expect(sleeps).toEqual([100]);
    release[0]();
    for (let i = 0; i < 20 && release.length < 3; i += 1) await Promise.resolve();
    expect(release).toHaveLength(3);
    expect(sleeps).toEqual([100, 100]);
    expect(maxInFlight).toBe(2);
    release[1]();
    release[2]();
    await Promise.all(pending);
    expect(budget.calls).toBe(3);
  });

  it("상한에 닿으면 다음 함수를 부르지 않는다", async () => {
    const { budget } = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 2 });
    const ran: number[] = [];
    await budget.run(async () => ran.push(1));
    await budget.run(async () => ran.push(2));
    await expect(budget.run(async () => ran.push(3))).rejects.toBeInstanceOf(CallBudgetExceeded);
    expect(ran).toEqual([1, 2]);
    expect(budget.calls).toBe(2);
  });

  it("429 는 Retry-After 를 하한으로 다시 시도하고 재시도도 상한에 넣는다", async () => {
    const { budget, sleeps } = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 5 });
    let attempts = 0;
    const value = await budget.run(async () => {
      attempts += 1;
      if (attempts === 1) throw new DoorayCliError("429", EXIT_RATE_LIMITED, { retryAfterMs: 250 });
      return "ok";
    });
    expect(value).toBe("ok");
    expect(attempts).toBe(2);
    expect(budget.calls).toBe(2);
    expect(sleeps).toEqual([263]);
  });

  it("Retry-After 12초는 지수 백오프 상한 8초에 잘리지 않는다", async () => {
    const { budget, sleeps } = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 5 });
    let attempts = 0;
    await budget.run(async () => {
      attempts += 1;
      if (attempts === 1) throw new DoorayCliError("429", EXIT_RATE_LIMITED, { retryAfterMs: 12_000 });
      return "ok";
    });
    expect(sleeps).toEqual([12_600]);
  });

  it("헤더가 없으면 첫 재시도를 400ms 로 벌린다", async () => {
    const { budget, sleeps } = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 5 });
    let attempts = 0;
    await budget.run(async () => {
      attempts += 1;
      if (attempts < 3) throw new DoorayCliError("429", EXIT_RATE_LIMITED);
      return "ok";
    });
    expect(sleeps).toEqual([400, 800]);
    expect(budget.calls).toBe(3);
  });

  it("상한 초과는 재시도하지 않고, 재시도를 다 써도 그대로 올린다", async () => {
    const { budget } = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 1, maxRetries: 2 });
    await expect(budget.run(async () => {
      throw new CallBudgetExceeded(1);
    })).rejects.toBeInstanceOf(CallBudgetExceeded);
    expect(budget.calls).toBe(1);

    const again = clockBudget({ delayMs: 0, concurrency: 1, maxCalls: 10, maxRetries: 1 });
    await expect(
      again.budget.run(async () => {
        throw new DoorayCliError("429", EXIT_RATE_LIMITED, { retryAfterMs: 0 });
      }),
    ).rejects.toMatchObject({ exitCode: EXIT_RATE_LIMITED });
    expect(again.budget.calls).toBe(2);
  });
});
