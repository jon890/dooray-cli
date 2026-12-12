export const driveWebAreaName = "드라이브";
/** 공식 API 에 없어 두 인증 방식 모두 저장된 웹 세션으로 실행하는 드라이브 명령. */
export const driveWebOnlySupport = {
  "drive share add": [],
  "drive share remove": [],
  "drive share list": [],
} as const;

/** 웹 방식에서도 제공하는 드라이브 명령. */
export const driveWebSupport: Readonly<Record<string, readonly string[]>> = {
  "drive list": [],
  "drive upload": [],
  "drive download": [],
  "drive mkdir": [],
  "drive move": [],
  "drive delete": [],
  "drive link create": [],
  "drive link list": [],
  "drive link delete": [],
  ...driveWebOnlySupport,
};
