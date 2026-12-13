import { describe, expect, it, vi } from "vitest";
import type { Config } from "@/config/types.js";
import { checkMailLogin } from "./login-check.js";

const base: Config = { version: 1, apiKey: "dummy-key", baseUrl: "https://api.dooray.com" };
const mailConfig: Config = { ...base, imapUsername: "user@example.com", imapPassword: "fake-app-password" };

function fakeClient(connect: () => Promise<void>) {
  return {
    connect: vi.fn(connect),
    usable: true,
    logout: vi.fn().mockResolvedValue(undefined),
    close: vi.fn(),
  };
}

describe("checkMailLogin", () => {
  it("메일 인증 정보가 없으면 접속하지 않고 설정 안 됨을 돌려준다", async () => {
    const createClient = vi.fn();
    const result = await checkMailLogin(base, { createClient });
    expect(result.status).toBe("not-configured");
    expect(result.fix).toContain("dooray setup");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("주소나 비밀번호 하나만 있으면 덜 된 설정으로 본다", async () => {
    const createClient = vi.fn();
    const result = await checkMailLogin({ ...base, imapUsername: "user@example.com" }, { createClient });
    expect(result.status).toBe("incomplete");
    expect(result.message).toContain("앱 비밀번호");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("로그인에 성공하면 로그아웃하고 성공을 돌려준다", async () => {
    const client = fakeClient(async () => {});
    const createClient = vi.fn().mockReturnValue(client);
    const result = await checkMailLogin(mailConfig, { createClient });
    expect(result).toEqual({ status: "ok", message: "메일(IMAP) 로그인에 성공했습니다." });
    expect(client.logout).toHaveBeenCalled();
    expect(createClient.mock.calls[0][0]).toMatchObject({ host: "imap.dooray.com", port: 993, connectionTimeout: 10_000 });
  });

  it("로그아웃 응답이 멈춰도 기한 안에 연결을 닫고 성공을 돌려준다", async () => {
    const client = fakeClient(async () => {});
    client.logout.mockReturnValue(new Promise<void>(() => {}));
    const started = Date.now();
    const result = await checkMailLogin(mailConfig, { createClient: () => client, timeoutMs: 30 });
    expect(result.status).toBe("ok");
    expect(client.close).toHaveBeenCalled();
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("인증 실패면 앱 비밀번호 재발급을 안내하고 비밀번호를 드러내지 않는다", async () => {
    const client = fakeClient(async () => {
      throw Object.assign(new Error("Command failed"), { authenticationFailed: true, responseText: "fake-app-password rejected" });
    });
    const result = await checkMailLogin(mailConfig, { createClient: () => client });
    expect(result.status).toBe("auth-failed");
    expect(result.fix).toContain("앱 비밀번호를 새로 발급");
    expect(result.fix).toContain("dooray setup");
    expect(result.fix).toContain(`printf '%s' "$PW" | dooray config set imap-password -`);
    expect(JSON.stringify(result)).not.toContain("fake-app-password");
    expect(client.close).toHaveBeenCalled();
  });

  it("연결 오류는 인증 실패와 구분한다", async () => {
    const client = fakeClient(async () => {
      throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    });
    const result = await checkMailLogin(mailConfig, { createClient: () => client });
    expect(result.status).toBe("failed");
    expect(result.message).toContain("imap.dooray.com:993");
  });

  it("시간 안에 응답이 없으면 연결을 끊고 응답 없음을 돌려준다", async () => {
    const client = fakeClient(() => new Promise<void>(() => {}));
    const result = await checkMailLogin(mailConfig, { createClient: () => client, timeoutMs: 20 });
    expect(result.status).toBe("timeout");
    expect(client.close).toHaveBeenCalled();
  });
});
