/**
 * 한 실행 안에서 읽기 호출의 간격, 동시 개수, 총량을 묶는다.
 * 쓰는 명령은 `messenger my-messages` 와 `post list --all-projects` 이고 둘 다 GET 만 부른다.
 *
 * 값
 * - 호출 시작 간격: 기본 250ms(초당 4회). `--delay` 는 0~60000
 * - 동시 호출: 기본 1, 최대 3
 * - 실행당 상한: 메시지 40, 업무 80. `--max-calls` 는 1~2000
 * - 재시도: 종료 코드 6 오류(HTTP 429 와 아래 「가려진 목록」)만 최대 2번 더 한다.
 *   대기는 Retry-After 가 있으면 그 값에 0~10% 지터를 더해 최대 15초, 없으면 400ms 부터 두 배씩 ±25% 지터로 최대 8초다
 * - 상한에 닿으면 모은 결과만 내고 종료 코드 6 으로 끝낸다. 0 으로 끝내면 잘린 결과를 전체로 읽는다
 *
 * 모든 요청은 클라이언트의 토큰 버킷도 지난다. 그 버킷은 프로세스 안에서만 공유돼 다른 프로세스와 토큰을 나누지 못하고,
 * 빈 결과로 한도가 숨는 경우도 있어 그 위에 이 예산을 둔다.
 * 기본 간격은 실측한 버킷(버스트 20, 초당 5개 충전)보다 느리게 잡았다. 응답 헤더가 다른 값을 주면 버킷은 그 값을 따른다.
 * 동시 개수만 낮추고 간격을 두지 않으면 짧은 호출이 연달아 끝날 때 순간 요청률이 다시 한도를 넘는다.
 *
 * 이 구간에서는 ky 재시도를 끈다(5xx 재시도도 함께 꺼진다). HTTP 한 번이 상한 한 번이고 재시도도 상한을 쓴다.
 */

import { DoorayCliError } from "./errors.js";
import { EXIT_PARAM_ERROR, EXIT_RATE_LIMITED } from "./exit-codes.js";
import { suppressClientRetry } from "./bulk-retry-scope.js";
import { computeRetryDelay } from "./retry-delay.js";

export const DEFAULT_BULK_DELAY_MS = 250;
export const DEFAULT_BULK_CONCURRENCY = 1;
export const MAX_BULK_CONCURRENCY = 3;
export const MAX_BULK_CALLS = 2000;
export const DEFAULT_MESSENGER_MAX_CALLS = 40;
export const DEFAULT_POST_MAX_CALLS = 80;

const DEFAULT_RATE_LIMIT_RETRIES = 2;

export const BULK_DELAY_HELP =
  "호출 사이 최소 간격(ms). 기본 250이라 초당 4회를 넘지 않는다. 0 이면 이 간격은 없고 토큰 버킷만 따른다";
export const BULK_CONCURRENCY_HELP = "동시에 진행할 호출 수. 기본 1, 최대 3";

export function bulkMaxCallsHelp(defaultMax: number): string {
  return `이 실행의 API 호출 상한. 기본 ${defaultMax}, 최대 ${MAX_BULK_CALLS}. 넘으면 모은 결과만 내고 종료 코드 6`;
}

export interface BulkLimitInput {
  delay?: string;
  concurrency?: string;
  maxCalls?: string;
}

/** 캐시를 채우는 조회가 대량 조회의 호출 예산과 간격을 같이 타게 한다. */
export type ApiPace = <T>(run: () => Promise<T>) => Promise<T>;

export interface BulkBudgetOptions {
  delayMs: number;
  concurrency: number;
  maxCalls: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

export class CallBudgetExceeded extends DoorayCliError {
  constructor(maxCalls: number) {
    super(
      `API 호출 상한 ${maxCalls}회에 도달해 멈췄습니다. 모은 결과만 출력했습니다. --max-calls 로 상한을 올릴 수 있습니다.`,
      EXIT_RATE_LIMITED,
    );
    this.name = "CallBudgetExceeded";
  }
}

function parseBoundedInt(raw: string | undefined, flag: string, min: number, max: number, fallback: number): number {
  if (raw == null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new DoorayCliError(
      `--${flag} 는 ${min} 이상 ${max} 이하의 정수여야 합니다.`,
      EXIT_PARAM_ERROR,
    );
  }
  return value;
}

export function parseBulkLimit(input: BulkLimitInput, defaults: { maxCalls: number }): {
  delayMs: number;
  concurrency: number;
  maxCalls: number;
} {
  return {
    delayMs: parseBoundedInt(input.delay, "delay", 0, 60_000, DEFAULT_BULK_DELAY_MS),
    concurrency: parseBoundedInt(input.concurrency, "concurrency", 1, MAX_BULK_CONCURRENCY, DEFAULT_BULK_CONCURRENCY),
    maxCalls: parseBoundedInt(input.maxCalls, "max-calls", 1, MAX_BULK_CALLS, defaults.maxCalls),
  };
}

/** `--all-projects` 가 아닐 때 대량 조회 옵션은 효력이 없다. 준 것만 알린다. */
export function warnIgnoredBulkLimit(input: BulkLimitInput): void {
  const names = [
    input.delay != null ? "--delay" : undefined,
    input.concurrency != null ? "--concurrency" : undefined,
    input.maxCalls != null ? "--max-calls" : undefined,
  ].filter((name): name is string => name != null);
  if (names.length === 0) return;
  process.stderr.write(`⚠  ${names.join(", ")} 는 --all-projects 에서만 적용됩니다. 무시합니다.\n`);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableRateLimit(error: unknown): error is DoorayCliError {
  // name 으로 상한 초과를 가른다. 테스트가 모듈을 다시 로드하면 instanceof 가 어긋난다.
  if (!(error instanceof Error) || error.name === "CallBudgetExceeded") return false;
  return (error as DoorayCliError).exitCode === EXIT_RATE_LIMITED;
}

export class BulkBudget {
  private used = 0;
  private active = 0;
  private nextStartAt = 0;
  private paceChain: Promise<void> = Promise.resolve();
  private readonly waiters: Array<() => void> = [];
  private readonly delayMs: number;
  private readonly concurrency: number;
  private readonly maxCalls: number;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;

  constructor(options: BulkBudgetOptions) {
    this.delayMs = options.delayMs;
    this.concurrency = options.concurrency;
    this.maxCalls = options.maxCalls;
    this.maxRetries = options.maxRetries ?? DEFAULT_RATE_LIMIT_RETRIES;
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? Math.random;
  }

  get calls(): number {
    return this.used;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await suppressClientRetry(() => this.attempt(fn));
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    while (this.active >= this.concurrency) {
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
      });
    }
    this.active += 1;
  }

  private release(): void {
    this.active -= 1;
    const next = this.waiters.shift();
    if (next) next();
  }

  private charge(): void {
    if (this.used >= this.maxCalls) throw new CallBudgetExceeded(this.maxCalls);
    this.used += 1;
  }

  /**
   * 다음 호출 시작을 delayMs 이후로 민다. 재시도면 백오프만큼은 더 기다린다.
   * 동시에 여러 호출이 들어와도 시작 시각 계산은 한 줄로 잇는다.
   */
  private async pace(minimumMs: number): Promise<void> {
    const run = this.paceChain.then(async () => {
      const start = this.now();
      const wait = Math.max(0, this.nextStartAt - start, minimumMs);
      this.nextStartAt = start + wait + this.delayMs;
      if (wait > 0) await this.sleep(wait);
    });
    this.paceChain = run.then(
      () => undefined,
      () => undefined,
    );
    await run;
  }

  private async attempt<T>(fn: () => Promise<T>): Promise<T> {
    let backoff = 0;
    for (let attempt = 0; ; attempt += 1) {
      this.charge();
      await this.pace(attempt === 0 ? 0 : backoff);
      try {
        return await fn();
      } catch (error) {
        if (!isRetryableRateLimit(error) || attempt >= this.maxRetries) throw error;
        backoff = computeRetryDelay({
          attempt: attempt + 1,
          retryAfterMs: error.retryAfterMs,
          random: this.random,
          capMs: 8000,
        });
      }
    }
  }
}

/**
 * 이번 페이지에 항목이 있어야 하는데 비면 성공이 아니라 호출 한도로 본다.
 * 요청한 페이지가 totalCount 밖이면 빈 결과는 호출 한도가 아니라 그 페이지의 끝이다.
 * 빈 배열은 HTTP 오류가 아니라 ky 는 다시 부르지 않는다. 이 검사를 `run` 안에서 부르면 종료 코드 6 이라 예산이 다시 시도한다.
 */
export function assertListNotHidden(
  totalCount: number | undefined,
  received: number,
  what: string,
  page?: { page: number; size: number },
): void {
  const total = totalCount ?? 0;
  if (total <= 0 || received > 0) return;
  if (page && page.size > 0 && page.page * page.size >= total) return;
  throw new DoorayCliError(
    `${what} 응답이 비어 있는데 totalCount 가 0이 아닙니다. 호출 한도로 결과가 가려진 것으로 보고 멈췄습니다.`,
    EXIT_RATE_LIMITED,
  );
}
