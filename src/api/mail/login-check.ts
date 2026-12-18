/**
 * 저장된 메일 인증 정보로 IMAP 로그인만 한 번 시도한다. `doctor` 가 쓴다.
 *
 * 메일함을 열거나 메일을 읽지 않고, 로그인 직후 로그아웃한다.
 * 진단이 오래 멈추지 않도록 연결 단계별 시간 제한과 전체 시간 제한을 함께 둔다. 전체 기한은 로그아웃까지 포함한다.
 * 결과 메시지에는 비밀번호를 넣지 않는다. 서버 오류 원문도 인증 실패면 쓰지 않는다.
 */
import { ImapFlow } from "imapflow";
import type { Config } from "@/config/types.js";
import { DEFAULTS } from "@/config/types.js";
import { closeImapClient } from "./imap.js";
import { toMailConnectionError } from "./errors.js";
import { EXIT_AUTH_ERROR } from "@/utils/exit-codes.js";

export const MAIL_LOGIN_TIMEOUT_MS = 10_000;

export type MailLoginStatus = "ok" | "auth-failed" | "failed" | "timeout" | "incomplete" | "not-configured";

export interface MailLoginResult {
  status: MailLoginStatus;
  /** 사람이 읽는 결과. 비밀번호를 담지 않는다. */
  message: string;
  /** 다음에 할 일. 성공이면 없다. */
  fix?: string;
}

type ImapLoginClient = Pick<ImapFlow, "connect" | "usable" | "logout" | "close">;

export interface MailLoginCheckDeps {
  createClient?: (options: ConstructorParameters<typeof ImapFlow>[0]) => ImapLoginClient;
  timeoutMs?: number;
}

const SETUP_FIX = "dooray setup 에서 메일을 사용하도록 하고 메일 주소와 앱 비밀번호를 저장하세요.";
const AUTH_FIX =
  "Dooray 메일 설정에서 앱 비밀번호를 새로 발급한 뒤 dooray setup 으로 다시 저장하세요. " +
  "비밀번호만 바꾸려면 printf '%s' \"$PW\" | dooray config set imap-password - 처럼 stdin 으로 넘기세요.";
const NETWORK_FIX = "네트워크와 메일 서버 주소(imap-host, imap-port)를 확인한 뒤 다시 실행하세요.";

export async function checkMailLogin(config: Config, deps: MailLoginCheckDeps = {}): Promise<MailLoginResult> {
  const hasUser = !!config.imapUsername;
  const hasPassword = !!config.imapPassword;
  if (!hasUser && !hasPassword) {
    return { status: "not-configured", message: "메일 인증 정보가 설정되어 있지 않습니다.", fix: SETUP_FIX };
  }
  if (!hasUser || !hasPassword) {
    const lacking = hasUser ? "앱 비밀번호" : "메일 주소";
    return { status: "incomplete", message: `메일 인증 정보에 ${lacking}가 없습니다.`, fix: SETUP_FIX };
  }

  const host = config.imapHost ?? DEFAULTS.imapHost;
  const port = config.imapPort ?? DEFAULTS.imapPort;
  const timeoutMs = deps.timeoutMs ?? MAIL_LOGIN_TIMEOUT_MS;
  const create = deps.createClient ?? ((options) => new ImapFlow(options));
  const client = create({
    host,
    port,
    secure: true,
    auth: { user: config.imapUsername!, pass: config.imapPassword! },
    logger: false,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });

  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    const outcome = await Promise.race([client.connect().then(() => "connected" as const), timedOut]);
    if (outcome === "timeout") {
      client.close();
      return {
        status: "timeout",
        message: `메일 서버(${host}:${port})가 ${Math.round(timeoutMs / 1000)}초 안에 응답하지 않았습니다.`,
        fix: NETWORK_FIX,
      };
    }
    // 로그아웃도 같은 기한 안에 둔다. 응답이 늦으면 기다리지 않고 연결을 닫는다. 로그인은 이미 성공했다.
    const closed = await Promise.race([closeImapClient(client).then(() => "closed" as const), timedOut]);
    if (closed === "timeout") client.close();
    return { status: "ok", message: "메일(IMAP) 로그인에 성공했습니다." };
  } catch (error) {
    client.close();
    const mapped = toMailConnectionError("IMAP", host, port, error);
    if (mapped.exitCode === EXIT_AUTH_ERROR) {
      return {
        status: "auth-failed",
        message: "메일(IMAP) 인증에 실패했습니다. 저장된 앱 비밀번호가 맞지 않거나 만료되었습니다.",
        fix: AUTH_FIX,
      };
    }
    return { status: "failed", message: mapped.message, fix: NETWORK_FIX };
  } finally {
    clearTimeout(timer);
  }
}
