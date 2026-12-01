/**
 * ky 재시도 설정. 429 의 Retry-After 는 ky 가 지터 없이 그대로 기다린다.
 * 헤더가 없을 때만 delay 가 지수 백오프와 지터를 낸다.
 * 공식 문서는 대기 시간을 적지 않고, 헤더가 있으면 그 값을 15초까지 따른다.
 */
import type { Options } from "ky";
import { computeRetryDelay } from "@/utils/retry-delay.js";

export const RATE_LIMIT_RETRY: Options["retry"] = {
  limit: 3,
  statusCodes: [408, 413, 429, 500, 502, 503, 504],
  backoffLimit: 8000,
  maxRetryAfter: 15_000,
  jitter: false,
  delay: (attemptCount: number) => computeRetryDelay({ attempt: attemptCount, capMs: 8000 }),
};
