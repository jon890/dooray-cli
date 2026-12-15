import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  resolveMessengerChannel: vi.fn(),
  stopSpinner: vi.fn(),
  client: { deleteChannelLog: vi.fn() },
}));

vi.mock("@/config/store.js", () => ({ getConfigOrThrow: mocks.getConfigOrThrow }));
vi.mock("@/api/dooray-client.js", () => ({ createClient: () => mocks.client }));
vi.mock("@/resolvers/messenger-channel.js", () => ({ resolveMessengerChannel: mocks.resolveMessengerChannel }));
vi.mock("@/utils/spinner.js", () => ({ startSpinner: vi.fn(), stopSpinner: mocks.stopSpinner }));

const CHANNEL_ID = "1234567890123456789";
const MESSAGE_ID = "2222333344445555666";

let stdout: ReturnType<typeof vi.spyOn>;

async function run(args: string[]): Promise<string> {
  vi.resetModules();
  const { messengerDeleteCommand } = await import("./delete.js");
  const program = new Command().name("dooray").option("--json").option("--quiet");
  program.addCommand(new Command("messenger").addCommand(messengerDeleteCommand));
  await program.parseAsync(["node", "dooray", "messenger", "delete", ...args]);
  return stdout.mock.calls.map((c: unknown[]) => c[0]).join("");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfigOrThrow.mockResolvedValue({});
  mocks.resolveMessengerChannel.mockResolvedValue(CHANNEL_ID);
  mocks.client.deleteChannelLog.mockResolvedValue({});
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => stdout.mockRestore());

describe("messenger delete", () => {
  it("해석한 대화방과 메시지 ID 로 한 번 삭제하고 세 출력 모드를 지킨다", async () => {
    expect(await run(["배포알림", MESSAGE_ID, "-y"])).toBe(`메시지가 삭제되었습니다: ${MESSAGE_ID}\n`);
    expect(mocks.resolveMessengerChannel).toHaveBeenCalledWith(mocks.client, "배포알림");
    expect(mocks.client.deleteChannelLog.mock.calls).toEqual([[CHANNEL_ID, MESSAGE_ID]]);
    stdout.mockClear();
    expect(JSON.parse(await run([CHANNEL_ID, MESSAGE_ID, "-y", "--json"]))).toEqual({ messageId: MESSAGE_ID, status: "deleted" });
    stdout.mockClear();
    expect(await run([CHANNEL_ID, MESSAGE_ID, "-y", "--quiet"])).toBe(`${MESSAGE_ID}\n`);
  });

  it("숫자 메시지 ID 가 아니면 설정을 읽기 전에 거절한다", async () => {
    await expect(run([CHANNEL_ID, "abc", "-y"])).rejects.toMatchObject({ exitCode: 3 });
    expect(mocks.getConfigOrThrow).not.toHaveBeenCalled();
    expect(mocks.client.deleteChannelLog).not.toHaveBeenCalled();
  });

  it("API 가 실패하면 성공을 출력하지 않고 에러를 그대로 낸다", async () => {
    const failure = new Error("403");
    mocks.client.deleteChannelLog.mockRejectedValue(failure);
    await expect(run([CHANNEL_ID, MESSAGE_ID, "-y"])).rejects.toBe(failure);
    expect(mocks.stopSpinner).toHaveBeenCalledWith(false);
    expect(stdout).not.toHaveBeenCalled();
  });
});
