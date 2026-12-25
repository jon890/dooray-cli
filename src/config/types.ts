/**
 * `~/.dooray/config.json` 의 설정이다. 환경 변수로 대신 넣는 경로는 없다.
 *
 * 비밀 필드는 `secret-store.ts` 의 `SECRET_FIELDS` 다. macOS 에서는 파일이 아니라 키체인에 둔다 (ADR-069).
 */
export interface Config {
  version: 1;
  /** Dooray API 토큰. 웹 방식이면 빈 문자열일 수 있다 */
  apiKey: string;
  /** 없으면 `api-key` 다 */
  authMode?: "api-key" | "web";
  /** `SESSION` 쿠키 값. 웹 방식에서 쓰는 비밀 필드다 */
  sessionCookie?: string;
  /**
   * API 주소. `dooray setup` 은 `API_ENDPOINTS` 에서 고르게 한다.
   * API 키 방식의 `config set` 은 자유 입력을 받고, 웹 방식은 알려진 클라우드의 https 주소만 받는다.
   */
  baseUrl: string;
  /** 회사 테넌트 이름. 웹 방식의 요청 호스트와, setup 이 안내하는 API 키 발급·메일 설정 링크를 만든다 */
  tenantName?: string;
  /** 메일 서버 주소와 포트의 기본값은 `DEFAULTS` 다. 사용자는 계정과 비밀번호만 넣으면 된다 */
  imapHost?: string;
  imapPort?: number;
  /** IMAP 로그인 이메일 */
  imapUsername?: string;
  /** IMAP 앱 비밀번호 */
  imapPassword?: string;
  smtpHost?: string;
  smtpPort?: number;
  /** `feedback --last` 가 쓸 직전 실행 기록을 남길지 (ADR-023) */
  trackLastRun?: boolean;
}

/** `config set` 이 받는 키. 알 수 없는 키를 거절할 때 이 목록을 안내한다. */
export const CONFIG_SET_KEYS = [
  "api-key",
  "auth-mode",
  "session-cookie",
  "base-url",
  "tenant-name",
  "imap-host",
  "imap-port",
  "imap-username",
  "imap-password",
  "smtp-host",
  "smtp-port",
  "track-last-run",
] as const;

export const API_ENDPOINTS = {
  "민간 클라우드": "https://api.dooray.com",
  "공공 클라우드": "https://api.gov-dooray.com",
  "공공 업무망 클라우드": "https://api.gov-dooray.co.kr",
  "금융 클라우드": "https://api.dooray.co.kr",
} as const;

export const DEFAULTS = {
  baseUrl: "https://api.dooray.com",
  tenantName: "example",
  imapHost: "imap.dooray.com",
  imapPort: 993,
  smtpHost: "smtp.dooray.com",
  smtpPort: 465,
} as const;
