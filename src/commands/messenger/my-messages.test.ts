import { beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import type { MessengerChannel, MessengerLog } from "@/api/messenger/types.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR, EXIT_RATE_LIMITED } from "../../utils/exit-codes.js";
import { isMySentMessage, selectMyMessages } from "./my-messages.js";

const ME_ID = "1111222233334444555";
const OTHER_ID = "2222333344445555666";
const THREAD_ID = "3333444455556666777";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  ensureMe: vi.fn(),
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
  client: {
    getMessengerChannels: vi.fn(),
    getChannelLogs: vi.fn(),
  },
}));

vi.mock("../../config/store.js", () => ({
  getConfigOrThrow: mocks.getConfigOrThrow,
}));

// 웹 방식 설정에서도 실제 웹 클라이언트를 만들지 않도록 진입점을 바꾼다.
vi.mock("../../api/dooray-client.js", () => ({
  createClient: () => mocks.client,
}));

vi.mock("../../resolvers/me.js", () => ({
  ensureMe: mocks.ensureMe,
}));

vi.mock("../../utils/spinner.js", () => ({
  startSpinner: mocks.startSpinner,
  stopSpinner: mocks.stopSpinner,
}));

function channel(over: Partial<MessengerChannel> & { id: string }): MessengerChannel {
  return {
    title: "",
    type: "direct",
    status: "normal",
    displayed: true,
    archivedAt: null,
    updatedAt: "2026-09-20T00:00:00.000+09:00",
    ...over,
  };
}

function log(over: Partial<MessengerLog> & { id: string }): MessengerLog {
  return {
    text: "안녕하세요",
    sentAt: "2026-09-20T01:00:00.000+09:00",
    sender: { type: "member", member: { organizationMemberId: ME_ID } },
    ...over,
  };
}

let lastStdout = "";

async function run(args: string[]): Promise<string> {
  vi.resetModules();
  const { messengerMyMessagesCommand } = await import("./my-messages.js");
  const program = new Command()
    .name("dooray")
    .option("--json", "JSON")
    .option("--quiet", "ID만");
  const messenger = new Command("messenger");
  messenger.addCommand(messengerMyMessagesCommand);
  program.addCommand(messenger);
  program.exitOverride();
  program.configureOutput({ writeErr: () => {} });
  messengerMyMessagesCommand.exitOverride();
  messengerMyMessagesCommand.configureOutput({ writeErr: () => {} });

  const chunks: string[] = [];
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  try {
    await program.parseAsync(["node", "dooray", "messenger", "my-messages", ...args]);
  } catch (error) {
    lastStdout = chunks.join("");
    throw error;
  } finally {
    stdout.mockRestore();
  }
  lastStdout = chunks.join("");
  return lastStdout;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfigOrThrow.mockResolvedValue({ apiKey: "test-api-key", baseUrl: "https://example.dooray.com" });
  mocks.ensureMe.mockResolvedValue({ id: ME_ID, name: "홍길동", orgId: "org-1" });
  mocks.client.getMessengerChannels.mockResolvedValue({ result: [] });
  mocks.client.getChannelLogs.mockResolvedValue({ result: [], hasMore: false });
});

describe("isMySentMessage", () => {
  it("내 멤버 메시지만 남기고 봇·웹훅·다른 사람은 뺀다", () => {
    expect(isMySentMessage(log({ id: "1" }), ME_ID)).toBe(true);
    expect(isMySentMessage(log({ id: "2", sender: { member: { organizationMemberId: ME_ID } } }), ME_ID)).toBe(true);
    expect(isMySentMessage(log({ id: "3", sender: { type: "bot", member: { organizationMemberId: ME_ID } } }), ME_ID)).toBe(false);
    expect(isMySentMessage(log({ id: "4", sender: { type: "webhook" } }), ME_ID)).toBe(false);
    expect(
      isMySentMessage(log({ id: "5", sender: { type: "member", member: { organizationMemberId: OTHER_ID } } }), ME_ID),
    ).toBe(false);
    expect(selectMyMessages([log({ id: "6", sentAt: "2026-09-01T00:00:00+09:00" })], ME_ID, Date.parse("2026-09-10T00:00:00+09:00"))).toEqual([]);
  });
});

describe("messenger my-messages", () => {
  it("최근 대화방만 고르고 내가 보낸 메시지의 JSON 에 대화방과 스레드를 담는다", async () => {
    const recent = channel({ id: "ch-recent", title: "배포", type: "private", updatedAt: "2026-09-21T00:00:00+09:00" });
    const older = channel({ id: "ch-old", title: "예전", updatedAt: "2026-09-01T00:00:00+09:00" });
    const direct = channel({ id: "ch-direct", type: "direct", updatedAt: "2026-09-22T00:00:00+09:00" });
    mocks.client.getMessengerChannels.mockResolvedValue({ result: [older, recent, direct] });
    mocks.client.getChannelLogs.mockImplementation(async (channelId: string, size: number) => {
      expect(size).toBe(30);
      if (channelId === "ch-recent") {
        return {
          result: [
            log({ id: "mine", text: "내가 보냄", sentAt: "2026-09-21T02:00:00+09:00", thread: { channelId: THREAD_ID, totalCount: "2" } }),
            log({ id: "other", sender: { type: "member", member: { organizationMemberId: OTHER_ID } } }),
            log({ id: "bot", sender: { type: "bot" } }),
          ],
          hasMore: false,
        };
      }
      return { result: [log({ id: "dm", text: "디엠", sentAt: "2026-09-22T03:00:00+09:00" })], hasMore: false };
    });

    const stdout = await run(["--channels", "2", "--delay", "0", "--json"]);
    const rows = JSON.parse(stdout) as Array<{ id: string; channelId: string; type: string; title?: string; text: string; thread?: { channelId: string } }>;
    expect(rows.map((row) => row.id)).toEqual(["dm", "mine"]);
    expect(rows[1]).toMatchObject({ channelId: "ch-recent", type: "private", title: "배포", text: "내가 보냄", thread: { channelId: THREAD_ID, totalCount: "2" } });
    expect(rows[0].title).toBeUndefined();
    expect(mocks.client.getChannelLogs.mock.calls.map((call) => call[0]).sort()).toEqual(["ch-direct", "ch-recent"]);
  });

  it("--since 는 오래된 대화방을 건너뛰고 메시지 sentAt 으로 거른다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({
      result: [
        channel({ id: "stale", updatedAt: "2026-08-01T00:00:00+09:00" }),
        channel({ id: "fresh", title: "최근", updatedAt: "2026-09-20T00:00:00+09:00" }),
      ],
    });
    mocks.client.getChannelLogs.mockResolvedValue({
      result: [
        log({ id: "keep", sentAt: "2026-09-20T08:00:00+09:00" }),
        log({ id: "drop", sentAt: "2026-09-01T08:00:00+09:00" }),
      ],
      hasMore: false,
    });

    const stdout = await run(["--since", "2026-09-10", "--delay", "0", "--json"]);
    expect(mocks.client.getChannelLogs).toHaveBeenCalledTimes(1);
    expect(mocks.client.getChannelLogs.mock.calls[0][0]).toBe("fresh");
    expect(JSON.parse(stdout).map((row: { id: string }) => row.id)).toEqual(["keep"]);
  });

  it("최근 N건이 --since 까지 닿지 않으면 알리고, 웹 방식에서는 --before 를 권하지 않는다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({
      result: [channel({ id: "fresh", title: "최근", updatedAt: "2026-09-20T00:00:00+09:00" })],
    });
    mocks.client.getChannelLogs.mockResolvedValue({
      result: [log({ id: "keep", sentAt: "2026-09-20T08:00:00+09:00" })],
      hasMore: true,
    });
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const stderrText = () => stderr.mock.calls.map((c) => String(c[0])).join("");
    try {
      await run(["--since", "2026-09-10", "--delay", "0", "--json"]);
      expect(stderrText()).toContain("--since 이전까지 닿지 않습니다. 그 이전 메시지는 messenger logs --before");

      stderr.mockClear();
      mocks.getConfigOrThrow.mockResolvedValue({ authMode: "web", baseUrl: "https://example.dooray.com" });
      await run(["--since", "2026-09-10", "--delay", "0", "--json"]);
      expect(stderrText()).toContain("--since 이전까지 닿지 않습니다.");
      expect(stderrText()).not.toContain("--before");
    } finally {
      stderr.mockRestore();
    }
  });

  it("--type 과 --per-channel 을 로그 조회에 반영한다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({
      result: [
        channel({ id: "room", type: "private", title: "그룹" }),
        channel({ id: "dm", type: "direct" }),
      ],
    });
    await run(["--type", "private", "--per-channel", "7", "--delay", "0", "--quiet"]);
    expect(mocks.client.getChannelLogs).toHaveBeenCalledTimes(1);
    expect(mocks.client.getChannelLogs).toHaveBeenCalledWith("room", 7);
  });

  it("호출 사이에 --delay 만큼 둔다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({
      result: [channel({ id: "a", updatedAt: "2026-09-22T00:00:00+09:00" }), channel({ id: "b", updatedAt: "2026-09-21T00:00:00+09:00" })],
    });
    const started = Date.now();
    await run(["--channels", "2", "--delay", "40"]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
    expect(mocks.client.getChannelLogs).toHaveBeenCalledTimes(2);
  });

  it("상한에 닿으면 받은 메시지만 내고 종료 코드 6이다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({
      result: [channel({ id: "a", updatedAt: "2026-09-22T00:00:00+09:00" }), channel({ id: "b", updatedAt: "2026-09-21T00:00:00+09:00" })],
    });
    mocks.client.getChannelLogs.mockResolvedValue({ result: [log({ id: "kept", text: "남김" })], hasMore: false });

    await expect(run(["--channels", "2", "--max-calls", "2", "--delay", "0", "--json"])).rejects.toMatchObject({
      exitCode: EXIT_RATE_LIMITED,
      message: expect.stringContaining("상한 2회"),
    });
    expect(JSON.parse(lastStdout)).toEqual([expect.objectContaining({ id: "kept" })]);
    expect(mocks.client.getChannelLogs).toHaveBeenCalledTimes(1);
  });

  it("429 는 기다린 뒤 그 대화방 로그를 다시 받는다", async () => {
    mocks.client.getMessengerChannels.mockResolvedValue({ result: [channel({ id: "a" })] });
    let calls = 0;
    mocks.client.getChannelLogs.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw new DoorayCliError("429", EXIT_RATE_LIMITED, { retryAfterMs: 0 });
      return { result: [log({ id: "after" })], hasMore: false };
    });

    const stdout = await run(["--delay", "0", "--json"]);
    expect(calls).toBe(2);
    expect(JSON.parse(stdout)[0].id).toBe("after");
  });

  it("개수가 범위를 벗어나면 조회 전에 거부한다", async () => {
    await expect(run(["--per-channel", "1001"])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect(mocks.getConfigOrThrow).not.toHaveBeenCalled();
  });
});
