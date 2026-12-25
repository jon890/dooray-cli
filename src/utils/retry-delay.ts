/**
 * 429 재시도 대기.
 *
 * 공식 문서의 요청 제한 절은 토큰 버킷이라고 적는다. 응답 헤더는 `X-RateLimit-Remaining`, `X-RateLimit-Requested-Tokens`,
 * `X-RateLimit-Burst-Capacity`, `X-RateLimit-Replenish-Rate` 이고, 토큰은 1초마다 보충량만큼 채워지며 버스트를 넘지 않는다.
 * 숫자는 예고 없이 바뀔 수 있으니 헤더를 쓰라고 한다. 토큰이 없으면 429 를 주고 잠시 뒤 다시 요청하라고만 한다.
 * Retry-After 와 기본 버스트·보충량의 숫자는 그 절에 없다.
 * 이 서술은 공식 페이지 본문을 열지 못해 같은 가이드를 옮긴 공개 문서로 확인했다.
 * 헤더가 있으면 그 시간 아래로 내려가지 않고(상한 15초 안에서), 없으면 지수 백오프에 지터를 섞는다.
 * ky 는 헤더가 있으면 이 함수를 부르지 않고 그 시간을 그대로 쓴다.
 */

export interface RetryDelayInput {
  /** 1부터. 첫 재시도가 1이다. */
  attempt: number;
  /** 밀리초. 0 이면 기다리지 않는다. */
  retryAfterMs?: number;
  /** 0 이상 1 미만. 지터에 쓴다. */
  random?: () => number;
  /** 지수 백오프 상한(ms). Retry-After 에는 적용하지 않는다. */
  capMs?: number;
  /** Retry-After 상한(ms). 기본 15초. */
  retryAfterCapMs?: number;
}

export function parseRetryAfter(headers: Headers, now = Date.now()): number | undefined {
  const raw = headers.get("retry-after");
  if (raw == null) return undefined;
  const value = raw.trim();
  if (value === "") return undefined;
  if (/^\d+(\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 1000)) : undefined;
  }
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return undefined;
  return Math.max(0, timestamp - now);
}

/** Retry-After 가 있으면 그 값에 0~10% 를 더하고, 없으면 400ms 부터 두 배씩 늘리며 ±25% 를 섞는다. */
export function computeRetryDelay(input: RetryDelayInput): number {
  const random = input.random ?? Math.random;
  const backoffCap = input.capMs ?? 8000;
  const retryAfterCap = input.retryAfterCapMs ?? 15_000;
  const retryAfter = input.retryAfterMs;
  if (retryAfter != null && Number.isFinite(retryAfter) && retryAfter >= 0) {
    const extra = retryAfter * 0.1 * random();
    return Math.min(retryAfterCap, Math.max(0, Math.round(retryAfter + extra)));
  }
  const exponent = Math.max(0, input.attempt - 1);
  const base = 400 * 2 ** exponent;
  const jittered = base + base * 0.25 * (random() * 2 - 1);
  return Math.min(backoffCap, Math.max(0, Math.round(jittered)));
}
