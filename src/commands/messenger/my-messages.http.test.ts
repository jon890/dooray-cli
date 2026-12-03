import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXIT_RATE_LIMITED } from "../../utils/exit-codes.js";
import { Command } from "commander";

const ME_ID = "1111222233334444555";
const CHANNEL_ID = "2222333344445555666";
const OTHER_CHANNEL = "3333444455556666777";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
  getMe: vi.fn(),
  setMe: vi.fn(),
}));

vi.mock("../../config/store.js", () => ({
  getConfigOrThrow: mocks.getConfigOrThrow,
}));

vi.mock("../../utils/spinner.js", () => ({
  startSpinner: mocks.startSpinner,
  stopSpinner: mocks.stopSpinner,
}));

vi.mock("../../cache/store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../cache/store.js")>();
  return { ...actual, getMe: mocks.getMe, setMe: mocks.setMe };
});

function envelope(result: unknown, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ header: { isSuccessful: true, resultCode: 0, resultMessage: "" }, result, ...extra });
}

async function run(args: string[]): Promise<string> {
  vi.resetModules();
  const { messengerMyMessagesCommand } = await import("./my-messages.js");
  const program = new Command().name("dooray").option("--json", "JSON");
  program.addCommand(new Command("messenger").addCommand(messengerMyMessagesCommand));
  program.exitOverride();
  const chunks: string[] = [];
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  try {
    await program.parseAsync(["node", "dooray", "messenger", "my-messages", ...args]);
  } finally {
    stdout.mockRestore();
  }
  return chunks.join("");
}

beforeEach(() => {
  mocks.getConfigOrThrow.mockResolvedValue({ apiKey: "test-api-key", baseUrl: "https://api.dooray.com" });
  mocks.getMe.mockResolvedValue({
    updatedAt: new Date().toISOString(),
    data: { id: ME_ID, name: "홍길동", orgId: "org-1" },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("messenger my-messages HTTP", () => {
  it("GET 만 부르고 내가 보낸 메시지만 남긴다", async () => {
    const methods: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const request = input instanceof Request ? input : new Request(input);
        methods.push(request.method);
        const url = new URL(request.url);
        if (url.pathname === "/messenger/v1/channels") {
          return new Response(
            envelope([
              {
                id: CHANNEL_ID,
                title: "배포",
                type: "private",
                status: "normal",
                displayed: true,
                updatedAt: "2026-09-20T00:00:00+09:00",
              },
              {
                id: OTHER_CHANNEL,
                title: "예전",
                type: "direct",
                status: "normal",
                displayed: true,
                updatedAt: "2026-08-01T00:00:00+09:00",
              },
            ]),
            { status: 200 },
          );
        }
        expect(url.pathname).toBe(`/messenger/v1/channels/${CHANNEL_ID}/logs`);
        expect(url.searchParams.get("size")).toBe("2");
        return new Response(
          envelope(
            [
              {
                id: "4444555566667777888",
                text: "내가 보냄",
                sentAt: "2026-09-20T01:00:00+09:00",
                sender: { type: "member", member: { organizationMemberId: ME_ID } },
                thread: { channelId: "9999888877776666555", totalCount: "1" },
              },
              {
                id: "9999999999999999999",
                text: "봇",
                sentAt: "2026-09-20T01:01:00+09:00",
                sender: { type: "webhook" },
              },
            ],
            { hasMore: false },
          ),
          { status: 200 },
        );
      }),
    );

    const stdout = await run(["--channels", "1", "--per-channel", "2", "--since", "2026-09-01", "--delay", "0", "--json"]);
    expect(methods.every((method) => method === "GET")).toBe(true);
    expect(methods).toHaveLength(2);
    expect(JSON.parse(stdout)).toEqual([
      expect.objectContaining({
        channelId: CHANNEL_ID,
        type: "private",
        title: "배포",
        text: "내가 보냄",
        thread: { channelId: "9999888877776666555", totalCount: "1" },
      }),
    ]);
  });

  it("로그가 429 이면 Retry-After 뒤에 다시 GET 한다", async () => {
    let logs = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const url = new URL((input instanceof Request ? input : new Request(input)).url);
        if (url.pathname === "/messenger/v1/channels") {
          return new Response(
            envelope([{ id: CHANNEL_ID, title: "배포", type: "direct", status: "normal", displayed: true, updatedAt: "2026-09-20T00:00:00+09:00" }]),
            { status: 200 },
          );
        }
        logs += 1;
        if (logs === 1) return new Response("{}", { status: 429, headers: { "Retry-After": "0" } });
        return new Response(
          envelope([{ id: "4444555566667777888", text: "재시도", sentAt: "2026-09-20T01:00:00+09:00", sender: { type: "member", member: { organizationMemberId: ME_ID } } }], { hasMore: false }),
          { status: 200 },
        );
      }),
    );

    const stdout = await run(["--channels", "1", "--delay", "0", "--json"]);
    expect(logs).toBe(2);
    expect(JSON.parse(stdout)[0].text).toBe("재시도");
  });

  it("429 한 번은 호출 상한 한 번이고 ky 가 같은 요청을 더 보내지 않는다", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        calls += 1;
        const url = new URL((input instanceof Request ? input : new Request(input)).url);
        if (url.pathname === "/messenger/v1/channels") {
          return new Response(
            envelope([{ id: CHANNEL_ID, title: "배포", type: "direct", status: "normal", displayed: true, updatedAt: "2026-09-20T00:00:00+09:00" }]),
            { status: 200 },
          );
        }
        return new Response("{}", { status: 429, headers: { "Retry-After": "0" } });
      }),
    );

    await expect(run(["--channels", "1", "--max-calls", "2", "--delay", "0", "--json"])).rejects.toMatchObject({
      exitCode: EXIT_RATE_LIMITED,
    });
    expect(calls).toBe(2);
  });
});
