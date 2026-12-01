/**
 * 대량 조회가 진행 중이면 ky 의 재시도를 끈다.
 * 재시도를 예산 밖에서 하면 호출 상한과 간격이 HTTP 횟수와 어긋난다.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<true>();

export function clientRetrySuppressed(): boolean {
  return storage.getStore() === true;
}

export function suppressClientRetry<T>(run: () => Promise<T>): Promise<T> {
  return storage.run(true, run);
}
