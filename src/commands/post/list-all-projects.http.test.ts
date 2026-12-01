import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const ME_ID = "1111222233334444555";
const ALPHA_ID = "3333444455556666777";
const BETA_ID = "4444555566667777888";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
  getMe: vi.fn(),
  setMe: vi.fn(),
  getProjects: vi.fn(),
  setProjects: vi.fn(),
  getPrivateProjects: vi.fn(),
  setPrivateProjects: vi.fn(),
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
  return {
    ...actual,
    getMe: mocks.getMe,
    setMe: mocks.setMe,
    getProjects: mocks.getProjects,
    setProjects: mocks.setProjects,
    getPrivateProjects: mocks.getPrivateProjects,
    setPrivateProjects: mocks.setPrivateProjects,
  };
});

function envelope(result: unknown, totalCount = 0): string {
  return JSON.stringify({ header: { isSuccessful: true, resultCode: 0, resultMessage: "" }, result, totalCount });
}

function post(id: string, subject: string, createdAt: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    subject,
    number: 1,
    priority: "normal",
    workflowClass: "working",
    closed: false,
    createdAt,
    updatedAt: createdAt,
    taskNumber: `alpha/1`,
    project: { id: ALPHA_ID, code: "alpha" },
    workflow: { id: "workflow-1", name: "진행" },
    users: { from: { type: "member" }, to: [], cc: [] },
    ...extra,
  };
}

async function run(args: string[]): Promise<string> {
  vi.resetModules();
  const { postListCommand } = await import("./list.js");
  const program = new Command().name("dooray").option("--json", "JSON");
  program.addCommand(new Command("post").addCommand(postListCommand));
  program.exitOverride();
  const chunks: string[] = [];
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  try {
    await program.parseAsync(["node", "dooray", "post", "list", ...args]);
  } finally {
    stdout.mockRestore();
  }
  return chunks.join("");
}

beforeEach(() => {
  mocks.getConfigOrThrow.mockResolvedValue({ apiKey: "test-api-key", baseUrl: "https://api.dooray.com" });
  const fresh = new Date().toISOString();
  mocks.getMe.mockResolvedValue({ updatedAt: fresh, data: { id: ME_ID, name: "홍길동", orgId: "org-1" } });
  mocks.getProjects.mockResolvedValue({
    updatedAt: fresh,
    data: [
      { id: ALPHA_ID, code: "alpha" },
      { id: BETA_ID, code: "beta" },
    ],
  });
  mocks.getPrivateProjects.mockResolvedValue({ updatedAt: fresh, data: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("post list --all-projects HTTP", () => {
  it("프로젝트마다 GET 으로 담당 필터와 완료 제외를 보내고 완료 응답은 뺀다", async () => {
    const calls: Array<{ method: string; url: URL }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const request = input instanceof Request ? input : new Request(input);
        const url = new URL(request.url);
        calls.push({ method: request.method, url });
        if (url.pathname.endsWith(`/${ALPHA_ID}/posts`)) {
          return new Response(
            envelope(
              [
                post("1111111111111111111", "열린 업무", "2026-09-02T00:00:00+09:00"),
                post("2222222222222222222", "완료 업무", "2026-09-03T00:00:00+09:00", { closed: true, workflowClass: "closed" }),
              ],
              2,
            ),
            { status: 200 },
          );
        }
        return new Response(envelope([post("1234567890123456789", "베타", "2026-09-20T00:00:00+09:00", { project: { id: BETA_ID, code: "beta" } })], 1), { status: 200 });
      }),
    );

    const started = Date.now();
    const stdout = await run(["--to", "me", "--exclude-closed", "--all-projects", "--delay", "40", "--json"]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(30);
    expect(calls.every((call) => call.method === "GET")).toBe(true);
    expect(calls.map((call) => call.url.pathname).sort()).toEqual(
      [`/project/v1/projects/${ALPHA_ID}/posts`, `/project/v1/projects/${BETA_ID}/posts`].sort(),
    );
    for (const call of calls) {
      expect(call.url.searchParams.get("toMemberIds")).toBe(ME_ID);
      expect(call.url.searchParams.get("postWorkflowClasses")).toBe("backlog,registered,working");
      expect(call.url.searchParams.get("size")).toBe("20");
    }
    const subjects = (JSON.parse(stdout) as Array<{ subject: string }>).map((item) => item.subject);
    expect(subjects).toEqual(["베타", "열린 업무"]);
  });

  it("--all 은 다음 페이지를 GET 하고 429 는 Retry-After 뒤에 다시 받는다", async () => {
    mocks.getProjects.mockResolvedValue({
      updatedAt: new Date().toISOString(),
      data: [{ id: ALPHA_ID, code: "alpha" }],
    });
    const pages: string[] = [];
    let first = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: Request | string) => {
        const url = new URL((input instanceof Request ? input : new Request(input)).url);
        const page = url.searchParams.get("page") ?? "";
        expect(url.searchParams.get("size")).toBe("100");
        if (page === "0" && first) {
          first = false;
          return new Response("{}", { status: 429, headers: { "Retry-After": "0" } });
        }
        pages.push(page);
        if (page === "0") {
          return new Response(
            envelope(
              Array.from({ length: 100 }, (_, index) => post(`page0-${index}`, "첫 페이지", "2026-09-01T00:00:00+09:00")),
              101,
            ),
            { status: 200 },
          );
        }
        return new Response(envelope([post("page1-0", "둘째 페이지", "2026-08-01T00:00:00+09:00")], 101), { status: 200 });
      }),
    );

    const stdout = await run(["--all-projects", "--all", "--delay", "0", "--json"]);
    expect(pages).toEqual(["0", "1"]);
    expect(JSON.parse(stdout)).toHaveLength(101);
  });
});
