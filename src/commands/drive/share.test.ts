import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardWebCommand } from "@/commands/web-support.js";

const getConfig = vi.hoisted(() => vi.fn());
vi.mock("@/config/store.js", () => ({ getConfig, warnConfigFileSecurity: vi.fn() }));
vi.mock("@/cache/store.js", () => ({
  getProjects: vi.fn().mockResolvedValue(undefined), setProjects: vi.fn(),
  getPrivateProjects: vi.fn().mockResolvedValue(undefined), setPrivateProjects: vi.fn(),
  isExpired: vi.fn(() => true),
}));

const DRIVE = "20";
const FILE = "12";
const A = "101";
const B = "102";
const C = "103";
const config = { authMode: "api-key", baseUrl: "https://api.dooray.com", tenantName: "my-org", sessionCookie: "fake-session" };
const ok = (result: unknown) => Response.json({ header: { isSuccessful: true, resultCode: 0, resultMessage: "" }, result });
const fail = (resultCode: number, status = 200) => Response.json({ header: { isSuccessful: false, resultCode, resultMessage: "실패" } }, { status });
const entry = (id: string) => ({ type: "member", member: { organizationMemberId: id } });
const people: Record<string, { name: string; email: string }> = {
  [A]: { name: "홍길동", email: "hong@example.com" },
  [B]: { name: "김철수", email: "kim@example.com" },
  [C]: { name: "이영희", email: "lee@example.com" },
};

/** 파일 조회 응답. `to` 는 편집, `cc` 는 보기 칸이다. */
function fileResult(to: string[], cc: string[], { share = true, type = "file", known = Object.keys(people) } = {}) {
  return {
    content: {
      id: FILE, type, name: "보고서.pdf",
      users: { to: to.map(entry), cc: cc.map(entry) },
      me: { permissions: share ? ["read", "share"] : ["read"] },
    },
    references: {
      organizationMemberMap: Object.fromEntries(known.map((id) => [id, { organizationMemberId: id, name: people[id]!.name, emailAddress: people[id]!.email }])),
    },
  };
}

type Handler = (request: Request, body: unknown) => Response | Promise<Response>;
let routes: Map<string, Handler[]>;
const calls: { method: string; path: string; body: unknown; cookie: string | null; auth: boolean }[] = [];

function on(method: string, path: string, ...handlers: Handler[]) {
  routes.set(`${method} ${path}`, [...(routes.get(`${method} ${path}`) ?? []), ...handlers]);
}

/** 이름이나 이메일 검색에 people 표로 답한다. */
function searchByPeople(request: Request) {
  const url = new URL(request.url);
  const name = url.searchParams.get("name");
  const email = url.searchParams.get("externalEmailAddresses");
  const hits = Object.entries(people)
    .filter(([, p]) => (name ? p.name.includes(name) : p.email === email?.toLowerCase()))
    .map(([id, p]) => ({ id, name: p.name, externalEmailAddress: p.email }));
  return ok({ contents: hits, totalCount: hits.length });
}

const request = vi.fn(async (req: Request) => {
  const url = new URL(req.url);
  const text = req.method === "GET" ? "" : await req.text();
  const body = text ? JSON.parse(text) : undefined;
  calls.push({ method: req.method, path: url.pathname, body, cookie: req.headers.get("Cookie"), auth: req.headers.has("Authorization") });
  const key = `${req.method} ${url.pathname}`;
  const queue = routes.get(key);
  if (!queue?.length) throw new Error(`예상하지 않은 요청: ${key}`);
  const handler = queue.length > 1 ? queue.shift()! : queue[0]!;
  return handler(req, body);
});

let stdout: string;
let stderr: string;
beforeEach(() => {
  routes = new Map();
  calls.length = 0;
  getConfig.mockReset().mockResolvedValue({ state: "ok", config });
  request.mockClear();
  vi.stubGlobal("fetch", request);
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => { stderr += String(chunk); return true; });
  on("GET", "/v2/wapi/drives", () => ok([{ id: DRIVE, type: "private" }]));
  on("GET", "/v2/wapi/members", (req) => searchByPeople(req));
  on("GET", `/v2/wapi/drives/${DRIVE}`, () => ok({ content: { id: DRIVE, members: [] } }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function run(argv: string[]) {
  vi.resetModules();
  const { driveCommand } = await import("./index.js");
  const program = new Command().name("dooray").option("--json").option("--quiet").exitOverride();
  program.hook("preAction", (_program, command) => guardWebCommand(command, async () => "api-key"));
  program.addCommand(driveCommand);
  await program.parseAsync(argv, { from: "user" });
}

const puts = () => calls.filter((c) => c.method === "PUT");
const filePath = `/v2/wapi/drives/${DRIVE}/files/${FILE}`;

describe("drive share add", () => {
  it("--viewer 와 --editor 를 반복하면 한 번의 저장에 모두 담고 바뀐 사람을 한 줄씩 낸다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([C], [A, B])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동", "--viewer", "kim@example.com", "--editor", "이영희"]);
    expect(puts()).toHaveLength(1);
    expect(puts()[0]!.body).toEqual({ users: { to: [entry(C)], cc: [entry(A), entry(B)] } });
    expect(stdout.trim().split("\n")).toEqual([
      "편집 공유: 이영희 <lee@example.com>",
      "보기 공유: 홍길동 <hong@example.com>",
      "보기 공유: 김철수 <kim@example.com>",
    ]);
  });

  it("api-key 설정에서도 Authorization 없이 SESSION 쿠키로 웹 경로를 부른다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([], [A])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(getConfig).toHaveBeenCalledWith({ sessionOnly: true });
    for (const call of calls) {
      expect(call.cookie).toBe("SESSION=fake-session");
      expect(call.auth).toBe(false);
    }
  });

  it("보기로 공유된 사람을 --editor 로 넣으면 편집으로 옮기고 다른 공유 대상은 그대로 둔다", async () => {
    on("GET", filePath, () => ok(fileResult([B], [A])), () => ok(fileResult([B, A], [])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "add", FILE, "--private", "--editor", "홍길동"]);
    expect(puts()[0]!.body).toEqual({ users: { to: [entry(B), entry(A)], cc: [] } });
    expect(stdout).toBe("보기에서 편집(으)로: 홍길동 <hong@example.com>\n");
  });

  it("같은 권한으로 다시 넣으면 저장하지 않고 이미 공유됨을 stderr 로 알린 뒤 성공한다", async () => {
    on("GET", filePath, () => ok(fileResult([], [A])));
    await run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(puts()).toHaveLength(0);
    expect(stdout).toBe("");
    expect(stderr).toContain("이미 공유됨: 홍길동 <hong@example.com>");
  });

  it("이미 드라이브 멤버인 사람도 넣고, 드라이브 멤버라 접근할 수 있다고 stderr 로 알린다", async () => {
    routes.delete(`GET /v2/wapi/drives/${DRIVE}`);
    on("GET", `/v2/wapi/drives/${DRIVE}`, () => ok({ content: { id: DRIVE, members: [{ organizationMemberId: A, role: "member" }] } }));
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([], [A])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(puts()).toHaveLength(1);
    expect(stderr).toContain("이미 드라이브 멤버라 접근할 수 있다: 홍길동 <hong@example.com>");
  });

  it("드라이브 멤버 조회가 실패해도 공유는 성공하고 경고만 낸다", async () => {
    routes.delete(`GET /v2/wapi/drives/${DRIVE}`);
    on("GET", `/v2/wapi/drives/${DRIVE}`, () => fail(-1, 500));
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([], [A])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(stdout).toContain("보기 공유: 홍길동");
    expect(stderr).toContain("경고: 드라이브 멤버를 확인하지 못했습니다");
  });

  it("--json 은 저장 뒤 다시 조회한 웹 응답의 {to, cc} 를 낸다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([], [A])));
    on("PUT", filePath, () => ok(null));
    await run(["--json", "drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(JSON.parse(stdout)).toEqual({ to: [], cc: [entry(A)] });
  });

  it("--quiet 은 바뀐 멤버 id 만 낸다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])), () => ok(fileResult([], [A])));
    on("PUT", filePath, () => ok(null));
    await run(["--quiet", "drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]);
    expect(stdout).toBe(`${A}\n`);
  });

  it("여러 사람 중 하나라도 찾지 못하면 아무것도 저장하지 않고 종료 코드 3으로 끝난다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동", "--viewer", "없는사람"]))
      .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("조직에서 찾을 수 없음") });
    expect(puts()).toHaveLength(0);
  });

  it("조직에 없는 이메일이면 조직 밖 주소라고 알리고 저장하지 않는다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "someone@outside.example"]))
      .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("조직 밖 메일 주소는 공유할 수 없음") });
    expect(puts()).toHaveLength(0);
  });

  it("이름이 여러 사람에게 맞으면 후보를 보이고 저장하지 않는다", async () => {
    people["104"] = { name: "홍길순", email: "soon@example.com" };
    try {
      on("GET", filePath, () => ok(fileResult([], [])));
      await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길"]))
        .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("홍길순 <soon@example.com>") });
      expect(puts()).toHaveLength(0);
    } finally {
      delete people["104"];
    }
  });

  it("다르게 쓴 두 입력이 같은 사람으로 풀려 서로 다른 칸에 오면 저장하지 않고 종료 코드 3이다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동", "--editor", "hong@example.com"]))
      .rejects.toMatchObject({ exitCode: 3 });
    expect(puts()).toHaveLength(0);
  });

  it("같은 값을 --viewer 와 --editor 에 함께 주면 설정을 읽기 전에 종료 코드 3이다", async () => {
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동", "--editor", "홍길동"]))
      .rejects.toMatchObject({ exitCode: 3 });
    expect(getConfig).not.toHaveBeenCalled();
  });

  it("--viewer 와 --editor 가 모두 없으면 설정을 읽기 전에 종료 코드 3이다", async () => {
    await expect(run(["drive", "share", "add", FILE, "--private"])).rejects.toMatchObject({ exitCode: 3 });
    expect(getConfig).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("공유 권한이 없는 파일이면 사람을 찾지 않고 저장하지 않은 채 종료 코드 2다", async () => {
    on("GET", filePath, () => ok(fileResult([], [], { share: false })));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]))
      .rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("공유할 권한이 없습니다") });
    expect(calls.some((c) => c.path === "/v2/wapi/members")).toBe(false);
    expect(puts()).toHaveLength(0);
  });

  it("서버가 저장을 권한으로 거절하면 종료 코드 2다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])));
    on("PUT", filePath, () => new Response(null, { status: 403 }));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"])).rejects.toMatchObject({ exitCode: 2 });
  });

  it("폴더 id 면 저장하지 않고 종료 코드 3이다", async () => {
    on("GET", filePath, () => ok(fileResult([], [], { type: "folder" })));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"])).rejects.toMatchObject({ exitCode: 3 });
    expect(puts()).toHaveLength(0);
  });

  it("없는 파일이면 찾을 수 없다고 알리고 종료 코드 1이다", async () => {
    on("GET", filePath, () => fail(-100201));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]))
      .rejects.toMatchObject({ exitCode: 1, message: expect.stringContaining("찾을 수 없습니다") });
  });

  it("저장 뒤 다시 조회가 실패하면 저장은 됐다고 알린다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])), () => fail(-1, 500));
    on("PUT", filePath, () => ok(null));
    await expect(run(["drive", "share", "add", FILE, "--private", "--viewer", "홍길동"]))
      .rejects.toMatchObject({ message: expect.stringContaining("공유는 저장했고") });
    expect(puts()).toHaveLength(1);
  });

  it("프로젝트 코드로 드라이브를 지정하면 공개 API 캐시를 쓰지 않고 웹 프로젝트 목록에서 찾는다", async () => {
    const project = "30";
    on("GET", "/wapi/project/v1/projects", () => Response.json({
      header: { isSuccessful: true, resultCode: 0, resultMessage: "" },
      result: [{ id: project, code: "my-project", type: "public", state: "active" }], totalCount: 1,
    }));
    on("GET", `/v2/wapi/drives/${project}`, () => ok({ content: { id: DRIVE } }));
    on("GET", filePath, () => ok(fileResult([], [A])));
    await run(["drive", "share", "list", "my-project", FILE]);
    expect(stdout).toContain("홍길동");
  });

  it("프로젝트 드라이브 링크로 드라이브를 지정한다", async () => {
    const link = "https://example.dooray.com/drive/30";
    on("GET", "/v2/wapi/drives/30", () => ok({ content: { id: DRIVE } }));
    on("GET", filePath, () => ok(fileResult([], [A])));
    await run(["drive", "share", "add", link, FILE, "--viewer", "홍길동"]);
    expect(stderr).toContain("이미 공유됨");
  });
});

describe.each([
  ["api-key", undefined],
  ["web", undefined],
  ["api-key", 401],
  ["web", 401],
])("세션 쿠키 (%s 방식, 응답 %s)", (authMode, status) => {
  it("세션이 없거나 만료되면 저장 방법을 안내하고 종료 코드 3이다", async () => {
    getConfig.mockResolvedValue({ state: "ok", config: { ...config, authMode, sessionCookie: status ? "fake-session" : undefined } });
    routes.delete("GET /v2/wapi/drives");
    if (status) on("GET", "/v2/wapi/drives", () => new Response(null, { status }));
    await expect(run(["drive", "share", "list", FILE, "--private"])).rejects.toMatchObject({
      exitCode: 3, message: expect.stringContaining("dooray config set session-cookie -"),
    });
  });
});

describe("drive share 인자 순서", () => {
  it("드라이브와 파일 id 두 인자를 주면 첫 인자를 드라이브, 둘째 인자를 파일 id 로 읽는다", async () => {
    on("GET", "/v2/wapi/drives/30", () => ok({ content: { id: DRIVE } }));
    on("GET", filePath, () => ok(fileResult([], [A])));
    await run(["drive", "share", "list", "https://example.dooray.com/drive/30", FILE]);
    expect(stdout).toContain("홍길동");
  });

  it("--private 와 파일 id 한 인자를 주면 그 인자를 파일 id 로 읽는다", async () => {
    on("GET", filePath, () => ok(fileResult([], [A])));
    await run(["drive", "share", "list", FILE, "--private"]);
    expect(stdout).toContain("홍길동");
  });

  it.each(["add", "remove", "list"])("드라이브 없이 파일 id 하나만 주면 %s 는 API 를 부르기 전에 종료 코드 3이다", async (sub) => {
    const extra = sub === "add" ? ["--viewer", "홍길동"] : sub === "remove" ? ["--member", "홍길동"] : [];
    await expect(run(["drive", "share", sub, FILE, ...extra]))
      .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("--private") });
    expect(getConfig).not.toHaveBeenCalled();
  });
});

describe("drive share remove", () => {
  it("뺀 사람만 목록에서 빠지고 다른 사람은 그대로다", async () => {
    on("GET", filePath, () => ok(fileResult([B], [A, C])), () => ok(fileResult([B], [C])));
    on("PUT", filePath, () => ok(null));
    await run(["drive", "share", "remove", FILE, "--private", "--member", "홍길동"]);
    expect(puts()[0]!.body).toEqual({ users: { to: [entry(B)], cc: [entry(C)] } });
    expect(stdout).toBe("공유 해제(보기): 홍길동 <hong@example.com>\n");
  });

  it("공유되지 않은 사람을 빼면 저장하지 않고 공유되지 않음을 알린 뒤 성공한다", async () => {
    on("GET", filePath, () => ok(fileResult([B], [])));
    await run(["drive", "share", "remove", FILE, "--private", "--member", "홍길동"]);
    expect(puts()).toHaveLength(0);
    expect(stderr).toContain("공유되지 않음: 홍길동");
  });

  it("공유 권한이 없으면 종료 코드 2다", async () => {
    on("GET", filePath, () => ok(fileResult([], [A], { share: false })));
    await expect(run(["drive", "share", "remove", FILE, "--private", "--member", "홍길동"])).rejects.toMatchObject({ exitCode: 2 });
    expect(puts()).toHaveLength(0);
  });

  it("--member 가 없으면 설정을 읽기 전에 종료 코드 3이다", async () => {
    await expect(run(["drive", "share", "remove", FILE, "--private"])).rejects.toMatchObject({ exitCode: 3 });
    expect(getConfig).not.toHaveBeenCalled();
  });
});

describe("drive share list", () => {
  it("표 머리에 전체 인원과 권한별 수를, 표에 권한, 이름, 이메일을 낸다", async () => {
    on("GET", filePath, () => ok(fileResult([B], [A, C])));
    await run(["drive", "share", "list", FILE, "--private"]);
    expect(stdout).toContain("전체 3명(편집 1, 보기 2)");
    expect(stdout).toMatch(/편집.*김철수.*kim@example\.com/);
    expect(stdout).toMatch(/보기.*홍길동.*hong@example\.com/);
  });

  it("이름을 찾지 못한 대상은 멤버 id 만 보이고 인원수에 넣는다", async () => {
    const gone = "109";
    on("GET", filePath, () => ok(fileResult([], [gone], { known: [] })));
    await run(["drive", "share", "list", FILE, "--private"]);
    expect(stdout).toContain("전체 1명(편집 0, 보기 1)");
    expect(stdout).toContain(gone);
  });

  it("아무에게도 공유하지 않았으면 빈 안내를 내고 성공한다", async () => {
    on("GET", filePath, () => ok(fileResult([], [])));
    await run(["drive", "share", "list", FILE, "--private"]);
    expect(stdout).toBe("이 파일을 공유받은 사람이 없습니다.\n");
  });

  it("공유 권한이 없어도 볼 수 있는 파일이면 공유 상태를 보인다", async () => {
    on("GET", filePath, () => ok(fileResult([], [A], { share: false })));
    await run(["drive", "share", "list", FILE, "--private"]);
    expect(stdout).toContain("홍길동");
  });

  it("--json 은 웹 응답의 {to, cc} 그대로, --quiet 은 멤버 id 를 한 줄씩 낸다", async () => {
    on("GET", filePath, () => ok(fileResult([B], [A])));
    await run(["--json", "drive", "share", "list", FILE, "--private"]);
    expect(JSON.parse(stdout)).toEqual({ to: [entry(B)], cc: [entry(A)] });
    stdout = "";
    await run(["--quiet", "drive", "share", "list", FILE, "--private"]);
    expect(stdout).toBe(`${B}\n${A}\n`);
  });

  it("--help 에 공식 API 가 없어 웹 경로와 세션 쿠키를 쓴다고 적는다", async () => {
    vi.resetModules();
    const { driveCommand } = await import("./index.js");
    const share = driveCommand.commands.find((c) => c.name() === "share")!;
    for (const sub of share.commands) {
      let help = "";
      sub.configureOutput({ writeOut: (s) => { help += s; } });
      sub.outputHelp();
      expect(help).toContain("웹 경로와 저장된 SESSION 쿠키");
    }
  });
});
