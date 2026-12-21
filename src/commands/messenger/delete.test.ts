import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  resolveMessengerChannelTarget: vi.fn(),
  promptDeletion: vi.fn(),
  stopSpinner: vi.fn(),
  client: { deleteChannelLog: vi.fn() },
}));

vi.mock("@/config/store.js", () => ({ getConfigOrThrow: mocks.getConfigOrThrow }));
vi.mock("@/api/dooray-client.js", () => ({ createClient: () => mocks.client }));
vi.mock("@/resolvers/messenger-channel.js", () => ({
  resolveMessengerChannelTarget: mocks.resolveMessengerChannelTarget,
}));
vi.mock("@/utils/spinner.js", () => ({ startSpinner: vi.fn(), stopSpinner: mocks.stopSpinner }));
// authorizeDeletion 은 실제 것을 쓰고 대화형 질문만 바꾼다.
vi.mock("@/utils/delete-confirmation.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/delete-confirmation.js")>()),
  promptDeletion: mocks.promptDeletion,
}));

const CHANNEL_ID = "1234567890123456789";
const MESSAGE_ID = "2222333344445555666";

let stdout: ReturnType<typeof vi.spyOn>;
let stderr: ReturnType<typeof vi.spyOn>;
const originalIsTTY = process.stdin.isTTY;

function setTTY(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value, configurable: true });
}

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
  mocks.resolveMessengerChannelTarget.mockResolvedValue({ id: CHANNEL_ID, title: "배포알림" });
  mocks.client.deleteChannelLog.mockResolvedValue({});
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});

afterEach(() => {
  stdout.mockRestore();
  stderr.mockRestore();
  setTTY(originalIsTTY);
});

describe("messenger delete", () => {
  it("해석한 대화방과 메시지 ID 로 한 번 삭제하고 세 출력 모드를 지킨다", async () => {
    expect(await run(["배포", MESSAGE_ID, "-y"])).toBe(`메시지가 삭제되었습니다: ${MESSAGE_ID} (대화방 ${CHANNEL_ID})\n`);
    expect(mocks.resolveMessengerChannelTarget).toHaveBeenCalledWith(mocks.client, "배포");
    expect(mocks.client.deleteChannelLog.mock.calls).toEqual([[CHANNEL_ID, MESSAGE_ID]]);
    expect(mocks.promptDeletion).not.toHaveBeenCalled();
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

  it("TTY 에서도 형식이 틀린 ID 는 확인을 묻기 전에 거절한다", async () => {
    setTTY(true);
    await expect(run([CHANNEL_ID, "abc"])).rejects.toMatchObject({
      exitCode: 3,
      message: expect.stringContaining("숫자 메시지 ID"),
    });
    expect(mocks.promptDeletion).not.toHaveBeenCalled();
    expect(mocks.getConfigOrThrow).not.toHaveBeenCalled();
  });

  it("확인 문구에 이름으로 골라진 대화방의 제목과 channelId, 메시지 ID 를 보여 준다", async () => {
    setTTY(true);
    mocks.promptDeletion.mockResolvedValue(true);
    await run(["배포", MESSAGE_ID]);
    expect(mocks.promptDeletion).toHaveBeenCalledWith(
      `대화방 "배포알림"(${CHANNEL_ID})의 메시지 ${MESSAGE_ID} 를 영구 삭제할까요?`,
    );
    // 확인에서 찾은 대화방을 다시 찾지 않고 그대로 삭제에 쓴다.
    expect(mocks.resolveMessengerChannelTarget).toHaveBeenCalledOnce();
    expect(mocks.client.deleteChannelLog.mock.calls).toEqual([[CHANNEL_ID, MESSAGE_ID]]);
  });

  it("channelId 를 직접 넣으면 제목 없이 channelId 를 보여 준다", async () => {
    setTTY(true);
    mocks.resolveMessengerChannelTarget.mockResolvedValue({ id: CHANNEL_ID });
    mocks.promptDeletion.mockResolvedValue(true);
    await run([CHANNEL_ID, MESSAGE_ID]);
    expect(mocks.promptDeletion).toHaveBeenCalledWith(`대화방 ${CHANNEL_ID}의 메시지 ${MESSAGE_ID} 를 영구 삭제할까요?`);
  });

  it("제목의 터미널 제어 문자는 확인 문구에서 지운다", async () => {
    setTTY(true);
    mocks.resolveMessengerChannelTarget.mockResolvedValue({ id: CHANNEL_ID, title: "배포\u001b[31m알림" });
    mocks.promptDeletion.mockResolvedValue(false);
    await run(["배포", MESSAGE_ID]);
    expect(mocks.promptDeletion.mock.calls[0][0]).not.toContain("\u001b");
  });

  it("확인을 거절하면 삭제하지 않는다", async () => {
    setTTY(true);
    mocks.promptDeletion.mockResolvedValue(false);
    expect(await run(["배포", MESSAGE_ID])).toBe("");
    expect(stderr).toHaveBeenCalledWith("취소되었습니다.\n");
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
