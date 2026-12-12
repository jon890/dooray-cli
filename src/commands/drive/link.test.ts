import { Command } from "commander";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { guardWebCommand } from "@/commands/web-support.js";

const getConfig = vi.hoisted(() => vi.fn());
const getConfigOrThrow = vi.hoisted(() => vi.fn());
vi.mock("@/config/store.js", () => ({ getConfig, getConfigOrThrow, warnConfigFileSecurity: vi.fn() }));
vi.mock("@/cache/store.js", () => ({
  getProjects: vi.fn().mockResolvedValue(undefined), setProjects: vi.fn(),
  getPrivateProjects: vi.fn().mockResolvedValue(undefined), setPrivateProjects: vi.fn(),
  isExpired: vi.fn(() => true),
}));
const promptDeletion = vi.hoisted(() => vi.fn());
vi.mock("@/utils/delete-confirmation.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/utils/delete-confirmation.js")>(),
  promptDeletion,
}));

const DRIVE = "20";
const FILE = "12";
const LINK = "31";
const apiKeyConfig = { authMode: "api-key", apiKey: "fake-key", baseUrl: "https://api.dooray.com" };
const webConfig = { authMode: "web", baseUrl: "https://api.dooray.com", tenantName: "my-org", sessionCookie: "fake-session" };
const WEB_ORIGIN = "https://my-org.dooray.com";
const ok = (result: unknown, extra: Record<string, unknown> = {}) => Response.json({ header: { isSuccessful: true, resultCode: 0, resultMessage: "" }, result, ...extra });
const fail = (status: number) => Response.json({ header: { isSuccessful: false, resultCode: -1, resultMessage: "거절" } }, { status });

/** 공식 단건 조회 응답의 result. 시각은 초 단위 UTC 다(2026-12-12 실측). */
const publicLink = (id: string, scope = "member") => ({
  id, createdAt: "2026-12-12T01:30:00Z", expiredAt: "2026-12-19T01:30:00Z",
  creator: { organizationMemberId: "101" }, sharedLink: `${WEB_ORIGIN}/share/abc${id}/def`, scope,
});
/** 같은 링크의 웹 목록 원소. 경로와 +09:00 시각을 준다. */
const webLink = (id: string, scope = "member") => ({
  id, createdAt: "2026-12-12T10:30:00+09:00", expiredAt: "2026-12-19T10:30:00+09:00", part: "file",
  createOrganizationMemberId: "101", sharedLink: `/share/abc${id}/def`, scope, serviceType: "drive",
});

type Handler = (request: Request, body: unknown) => Response | Promise<Response>;
let routes: Map<string, Handler[]>;
const calls: { method: string; path: string; query: URLSearchParams; body: unknown; auth: boolean; cookie: string | null }[] = [];

function on(method: string, path: string, ...handlers: Handler[]) {
  routes.set(`${method} ${path}`, [...(routes.get(`${method} ${path}`) ?? []), ...handlers]);
}

const request = vi.fn(async (req: Request) => {
  const url = new URL(req.url);
  const text = req.method === "GET" ? "" : await req.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: req.method, path: url.pathname, query: url.searchParams, body, auth: req.headers.has("Authorization"), cookie: req.headers.get("Cookie") });
  const key = `${req.method} ${url.pathname}`;
  const queue = routes.get(key);
  if (!queue?.length) throw new Error(`예상하지 않은 요청: ${key}`);
  const handler = queue.length > 1 ? queue.shift()! : queue[0]!;
  return handler(req, body);
});

const originalTz = process.env.TZ;
beforeAll(() => { process.env.TZ = "Asia/Seoul"; });
afterAll(() => { process.env.TZ = originalTz; });

let stdout: string;
let stderr: string;
const originalIsTTY = process.stdin.isTTY;
function useConfig(config: Record<string, unknown>) {
  getConfig.mockResolvedValue({ state: "ok", config });
  getConfigOrThrow.mockResolvedValue(config);
}
beforeEach(() => {
  routes = new Map();
  calls.length = 0;
  getConfig.mockReset();
  getConfigOrThrow.mockReset();
  useConfig(apiKeyConfig);
  promptDeletion.mockReset();
  request.mockClear();
  vi.stubGlobal("fetch", request);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-12T10:30:00+09:00") });
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => { stderr += String(chunk); return true; });
  // API 키 방식에서 파일 id 만 주면 공식 메타 조회가 드라이브를 알려 준다.
  on("GET", `/drive/v1/files/${FILE}`, () => ok({ id: FILE, driveId: DRIVE, name: "보고서.pdf", type: "file" }));
  on("GET", "/v2/wapi/drives", () => ok([{ id: DRIVE, type: "private" }]));
  on("GET", `/v2/wapi/drives/${DRIVE}/files/${FILE}`, () => ok({ content: { id: FILE, type: "file", name: "보고서.pdf" } }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Object.defineProperty(process.stdin, "isTTY", { value: originalIsTTY, configurable: true });
});

async function run(argv: string[]) {
  vi.resetModules();
  const { driveCommand } = await import("./index.js");
  const program = new Command().name("dooray").option("--json").option("--quiet").exitOverride();
  program.hook("preAction", (_program, command) => guardWebCommand(command, async () => "api-key"));
  program.addCommand(driveCommand);
  await program.parseAsync(argv, { from: "user" });
}

const publicLinks = `/drive/v1/drives/${DRIVE}/files/${FILE}/shared-links`;
const webLinks = `/v2/wapi/drives/${DRIVE}/files/${FILE}/shared-links`;

describe("drive link create", () => {
  it("API 키 방식은 기본 범위 member 와 7일 뒤 만료로 만들고, 단건 조회로 받은 주소와 범위와 만료를 낸다", async () => {
    on("POST", publicLinks, () => ok({ id: LINK }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK)));
    await run(["drive", "link", "create", FILE]);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ scope: "member", expiredAt: "2026-12-19T10:30:00+09:00" });
    expect(post.auth).toBe(true);
    expect(stdout).toContain(`공유 링크: ${WEB_ORIGIN}/share/abc${LINK}/def`);
    expect(stdout).toContain("범위: member");
    expect(stdout).toContain("만료: 2026-12-19 10:30");
  });

  it("--scope external 과 날짜 --expire 는 공식 범위와 그날 23:59:59 로 보내고 출력에 공식 범위를 낸다", async () => {
    on("POST", publicLinks, () => ok({ id: LINK }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK, "memberAndGuestAndExternal")));
    await run(["drive", "link", "create", FILE, "--scope", "external", "--expire", "2026-12-31"]);
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ scope: "memberAndGuestAndExternal", expiredAt: "2026-12-31T23:59:59+09:00" });
    expect(stdout).toContain("범위: memberAndGuestAndExternal");
  });

  it("--quiet 은 링크 주소만 낸다", async () => {
    on("POST", publicLinks, () => ok({ id: LINK }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK)));
    await run(["--quiet", "drive", "link", "create", FILE]);
    expect(stdout).toBe(`${WEB_ORIGIN}/share/abc${LINK}/def\n`);
  });

  it.each([
    [["--scope", "all"]],
    [["--expire", "0d"]],
    [["--expire", "2026-12-11"]],
    [["--expire", "next-week"]],
  ])("잘못된 입력 %j 는 설정도 읽지 않고 API 호출 없이 종료 코드 3 이다", async (extra) => {
    await expect(run(["drive", "link", "create", FILE, ...extra])).rejects.toMatchObject({ exitCode: 3 });
    expect(calls).toHaveLength(0);
    expect(getConfigOrThrow).not.toHaveBeenCalled();
  });

  it("권한이 없어 403 이면 공유 링크 권한 안내와 종료 코드 2 다", async () => {
    on("POST", publicLinks, () => fail(403));
    await expect(run(["drive", "link", "create", FILE])).rejects.toMatchObject({
      exitCode: 2, message: expect.stringContaining("프로젝트 관리자와 파일 생성자만"),
    });
  });

  it("만든 뒤 단건 조회가 실패하면 링크 id 와 함께 만들었다고 알린다", async () => {
    on("POST", publicLinks, () => ok({ id: LINK }));
    on("GET", `${publicLinks}/${LINK}`, () => fail(500));
    await expect(run(["drive", "link", "create", FILE])).rejects.toMatchObject({
      message: expect.stringContaining(`공유 링크(${LINK})는 만들었고`),
    });
  });

  it("웹 방식은 배열 본문으로 만들고 전후 목록을 비교해 새 링크를 공개 API 모양으로 낸다", async () => {
    useConfig(webConfig);
    on("GET", webLinks, () => ok({ contents: [webLink("30")], totalCount: 1 }), () => ok({ contents: [webLink("30"), webLink(LINK)], totalCount: 2 }));
    on("POST", webLinks, () => ok(null));
    await run(["--json", "drive", "link", "create", "--private", FILE]);
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual([{ scope: "member", expiredAt: "2026-12-19T10:30:00+09:00", part: "file", accessPermission: { restricted: { departmentIds: [], memberIds: [] } } }]);
    expect(post.cookie).toContain("fake-session");
    expect(JSON.parse(stdout)).toEqual(publicLink(LINK));
  });

  it("웹 방식에서 새 링크를 하나로 찾지 못하면 만들었다고 알리고 종료 코드 1 이다", async () => {
    useConfig(webConfig);
    on("GET", webLinks, () => ok({ contents: [], totalCount: 0 }), () => ok({ contents: [], totalCount: 0 }));
    on("POST", webLinks, () => ok(null));
    await expect(run(["drive", "link", "create", "--private", FILE])).rejects.toMatchObject({
      exitCode: 1, message: expect.stringContaining("공유 링크는 만들었고"),
    });
  });

  it("웹 방식에서 드라이브를 지정하지 않으면 API 호출 없이 종료 코드 3 이다", async () => {
    useConfig(webConfig);
    await expect(run(["drive", "link", "create", FILE])).rejects.toMatchObject({ exitCode: 3 });
    expect(calls).toHaveLength(0);
  });
});

describe("drive link list", () => {
  it("API 키 방식은 유효한 링크를 받고 링크마다 단건 조회로 만료 시각을 채워 표로 낸다", async () => {
    on("GET", publicLinks, () => ok([{ id: LINK, sharedLink: `${WEB_ORIGIN}/share/abc${LINK}/def`, scope: "member" }], { totalCount: 1 }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK)));
    await run(["drive", "link", "list", FILE]);
    expect(calls.find((c) => c.path === publicLinks)!.query.get("valid")).toBe("true");
    expect(stdout).toContain(LINK);
    expect(stdout).toContain(`${WEB_ORIGIN}/share/abc${LINK}/def`);
    expect(stdout).toContain("2026-12-19 10:30");
  });

  it("--expired 는 valid=false 로 만료된 링크만 받는다", async () => {
    on("GET", publicLinks, () => ok([], { totalCount: 0 }));
    await run(["drive", "link", "list", FILE, "--expired"]);
    expect(calls.find((c) => c.path === publicLinks)!.query.get("valid")).toBe("false");
    expect(stdout).toBe("만료된 공유 링크가 없습니다.\n");
  });

  it("링크가 없으면 stdout 안내와 함께 정상 종료한다", async () => {
    on("GET", publicLinks, () => ok([], { totalCount: 0 }));
    await run(["drive", "link", "list", FILE]);
    expect(stdout).toBe("유효한 공유 링크가 없습니다.\n");
  });

  it("--quiet 은 링크 id 를 한 줄씩 낸다", async () => {
    on("GET", publicLinks, () => ok([{ id: LINK, sharedLink: "x", scope: "member" }], { totalCount: 1 }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK)));
    await run(["--quiet", "drive", "link", "list", FILE]);
    expect(stdout).toBe(`${LINK}\n`);
  });

  it("웹 방식 --json 은 API 키 방식과 같은 공개 API 모양이다", async () => {
    on("GET", publicLinks, () => ok([{ id: LINK, sharedLink: "x", scope: "member" }], { totalCount: 1 }));
    on("GET", `${publicLinks}/${LINK}`, () => ok(publicLink(LINK)));
    await run(["--json", "drive", "link", "list", FILE]);
    const viaApiKey = JSON.parse(stdout);

    stdout = "";
    useConfig(webConfig);
    on("GET", webLinks, () => ok({ contents: [webLink(LINK)], totalCount: 1 }));
    await run(["--json", "drive", "link", "list", "--private", FILE]);
    expect(JSON.parse(stdout)).toEqual(viaApiKey);
    expect(calls.find((c) => c.path === webLinks)!.query.get("valid")).toBe("true");
  });

  it("도움말에 관리자가 아니면 자기가 만든 링크만 보인다고 적는다", async () => {
    vi.resetModules();
    const { driveCommand } = await import("./index.js");
    const list = driveCommand.commands.find((c) => c.name() === "link")!.commands.find((c) => c.name() === "list")!;
    let help = "";
    list.configureOutput({ writeOut: (s) => { help += s; } });
    list.outputHelp();
    expect(help).toContain("자기가 만든 링크만");
  });
});

describe("drive link delete", () => {
  it("non-TTY 에서 -y 가 없으면 설정을 읽지 않고 API 호출 없이 종료 코드 3 이다", async () => {
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    await expect(run(["drive", "link", "delete", FILE, LINK])).rejects.toMatchObject({ exitCode: 3 });
    expect(calls).toHaveLength(0);
    expect(getConfigOrThrow).not.toHaveBeenCalled();
  });

  it("-y 면 확인 없이 DELETE 를 한 번 부르고 지운 링크를 알린다", async () => {
    on("DELETE", `${publicLinks}/${LINK}`, () => ok(null));
    await run(["drive", "link", "delete", FILE, LINK, "-y"]);
    expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1);
    expect(promptDeletion).not.toHaveBeenCalled();
    expect(stdout).toBe(`공유 링크 삭제: ${LINK}\n`);
  });

  it("TTY 에서 확인을 거절하면 API 를 부르지 않고 정상 취소한다", async () => {
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
    promptDeletion.mockResolvedValue(false);
    await run(["drive", "link", "delete", FILE, LINK]);
    expect(calls).toHaveLength(0);
    expect(stderr).toContain("취소되었습니다");
  });

  it("인자가 셋이면 첫 인자를 드라이브 지정으로 보고 웹 경로로 지운다", async () => {
    useConfig(webConfig);
    on("DELETE", `${webLinks}/${LINK}`, () => ok(null));
    await run(["--json", "drive", "link", "delete", "--private", FILE, LINK, "-y"]);
    expect(JSON.parse(stdout)).toEqual({ id: LINK, deleted: true });
  });

  it("권한이 없어 403 이면 종료 코드 2 다", async () => {
    on("DELETE", `${publicLinks}/${LINK}`, () => fail(403));
    await expect(run(["drive", "link", "delete", FILE, LINK, "-y"])).rejects.toMatchObject({ exitCode: 2 });
  });
});
