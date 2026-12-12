export const streamWebAreaName = "스트림";
/** 공개 API 의 메일 항목에 도착 시각이 없어 두 인증 방식 모두 저장된 웹 세션으로 실행하는 stream 명령. */
export const streamWebOnlySupport = {
  "stream mail-index": [],
} as const;

/** stream 웹 지원 목록. */
export const streamWebSupport: Readonly<Record<string, readonly string[]>> = {
  "stream list": [],
  ...streamWebOnlySupport,
} as const;
