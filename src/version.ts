/**
 * 빌드할 때 tsup.config.ts 의 define 이 package.json 의 version 을 심는다.
 * 빌드하지 않고 소스를 직접 실행하면 그 값이 없어 "0.0.0-dev" 가 된다.
 */
declare const __DOORAY_CLI_VERSION__: string | undefined;

export const CLI_VERSION =
  typeof __DOORAY_CLI_VERSION__ === "string"
    ? __DOORAY_CLI_VERSION__
    : "0.0.0-dev";
