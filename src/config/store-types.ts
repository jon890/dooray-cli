/**
 * 설정 읽기·삭제 결과와 파일에 저장하는 설정의 타입.
 *
 * 읽기 결과는 없음·손상·읽기 실패·정상을 가른다. 하나로 뭉개면 손상된 파일에 `dooray setup` 을 안내하고,
 * 자격 증명이 남아 있는데 없었다고 보고한다. 호출부가 구분을 빠뜨리지 못하게 반환형에 넣었다.
 * 읽지 못한 상태에서 계정 설정을 바꾸면 이전 계정을 알 수 없으므로 캐시를 지우는 쪽으로 판정한다.
 */
import type { Config } from "@/config/types.js";

export type ConfigReadResult =
  | { state: "ok"; config: Config }
  | { state: "absent" }
  | { state: "invalid"; reason: string }
  | { state: "unreadable"; reason: string; source?: "keychain" };

export type ClearMailResult =
  | { state: "cleared"; hadCredentials: boolean }
  | { state: "absent" }
  | { state: "failed"; reason: string };

/** config.json 에 적힌 그대로의 형태다. `apiKey` 가 없을 수 있다. */
export type StoredConfig = Omit<Config, "apiKey"> & { apiKey?: string };

export type ConfigFileReadResult =
  | { state: "ok"; stored: StoredConfig }
  | Exclude<ConfigReadResult, { state: "ok" }>;
