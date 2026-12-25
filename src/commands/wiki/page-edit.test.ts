import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  resolveWikiPageInput: vi.fn(),
  readBodyInput: vi.fn(),
  openInEditor: vi.fn(),
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
  client: {
    getWikiPage: vi.fn(),
    updateWikiPage: vi.fn(),
    updateWikiPageTitle: vi.fn(),
    updateWikiPageContent: vi.fn(),
  },
}));

vi.mock("../../config/store.js", () => ({
  getConfigOrThrow: mocks.getConfigOrThrow,
}));

vi.mock("../../api/client.js", () => ({
  DoorayApiClient: vi.fn(function MockDoorayApiClient() {
    return mocks.client;
  }),
}));

vi.mock("../../resolvers/wiki-page-input.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../resolvers/wiki-page-input.js")>();
  return { ...actual, resolveWikiPageInput: mocks.resolveWikiPageInput };
});

vi.mock("../../editor/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../editor/index.js")>();
  return { ...actual, openInEditor: mocks.openInEditor };
});

vi.mock("@/body/body-input.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/body/body-input.js")>();
  return { ...actual, readBodyInput: mocks.readBodyInput };
});

vi.mock("../../utils/spinner.js", () => ({
  startSpinner: mocks.startSpinner,
  stopSpinner: mocks.stopSpinner,
}));

function page(mimeType?: string) {
  return {
    result: {
      id: "page-1",
      wikiId: "wiki-1",
      version: 1,
      root: false,
      creator: { type: "member", member: { organizationMemberId: "member-1" } },
      subject: "기존 제목",
      ...(mimeType != null && { body: { mimeType, content: "기존 본문" } }),
    },
  };
}

function exitOverrideAll(cmd: Command): void {
  cmd.exitOverride();
  cmd.configureOutput({ writeErr: () => {} });
  cmd.commands.forEach(exitOverrideAll);
}

async function createCommandTree(): Promise<Command> {
  vi.resetModules();
  const { wikiPageEditCommand } = await import("./page-edit.js");
  const program = new Command().name("dooray");
  const wikiCommand = new Command("wiki");
  wikiCommand.addCommand(wikiPageEditCommand);
  program.addCommand(wikiCommand);
  return program;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfigOrThrow.mockResolvedValue({
    apiKey: "test-api-key",
    baseUrl: "https://example.dooray.com",
  });
  mocks.resolveWikiPageInput.mockResolvedValue({ wikiId: "wiki-1", pageId: "page-1" });
  mocks.readBodyInput.mockResolvedValue("<p>새 본문</p>");
  mocks.client.getWikiPage.mockResolvedValue(page("text/x-markdown"));
  mocks.client.updateWikiPage.mockResolvedValue({});
  mocks.client.updateWikiPageTitle.mockResolvedValue({});
  mocks.client.updateWikiPageContent.mockResolvedValue({});
});

describe("wiki page edit 입력 형태", () => {
  // resolveWikiPageInput 자체의 동작은 resolvers/wiki-page-input.test.ts 가 확인한다.
  // 여기서는 명령이 무엇을 넘기는지만 본다.
  async function runEdit(argv: string[]): Promise<void> {
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    await program.parseAsync(["node", "dooray", "wiki", "edit", ...argv]);
    stdout.mockRestore();
  }

  it("--id 만 주면 idOpt 로 넘기고 positional 은 비운다", async () => {
    await runEdit(["--id", "page-1", "--body", "새 본문", "--mime-type", "text/x-markdown"]);

    expect(mocks.resolveWikiPageInput).toHaveBeenCalledWith(
      mocks.client,
      expect.objectContaining({ idOpt: "page-1", projectArg: undefined, pageIdArg: undefined }),
    );
  });

  it("--id 와 --project 를 함께 주면 project 로 넘긴다", async () => {
    await runEdit([
      "--id",
      "page-1",
      "--project",
      "my-wiki",
      "--body",
      "새 본문",
      "--mime-type",
      "text/x-markdown",
    ]);

    expect(mocks.resolveWikiPageInput).toHaveBeenCalledWith(
      mocks.client,
      expect.objectContaining({ idOpt: "page-1", project: "my-wiki" }),
    );
  });

  it("positional 두 개를 주면 projectArg 와 pageIdArg 로 넘긴다", async () => {
    await runEdit(["my-wiki", "page-1", "--body", "새 본문", "--mime-type", "text/x-markdown"]);

    expect(mocks.resolveWikiPageInput).toHaveBeenCalledWith(
      mocks.client,
      expect.objectContaining({
        projectArg: "my-wiki",
        pageIdArg: "page-1",
        idOpt: undefined,
        urlOpt: undefined,
      }),
    );
  });
});

describe("wiki page edit mimeType 보존", () => {
  it("--body 만 주면 원본을 조회해 text/html 을 유지한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page("text/html"));
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--body",
      "<p>새 본문</p>",
    ]);

    expect(mocks.client.getWikiPage).toHaveBeenCalledWith("wiki-1", "page-1");
    expect(mocks.client.updateWikiPageContent).toHaveBeenCalledWith("wiki-1", "page-1", {
      body: { mimeType: "text/html", content: "<p>새 본문</p>" },
    });
    stdout.mockRestore();
  });

  it("--title 과 --body 를 함께 주면 text/html 을 유지한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page("text/html"));
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--title",
      "새 제목",
      "--body",
      "<p>새 본문</p>",
    ]);

    expect(mocks.client.updateWikiPage).toHaveBeenCalledWith("wiki-1", "page-1", {
      subject: "새 제목",
      body: { mimeType: "text/html", content: "<p>새 본문</p>" },
    });
    stdout.mockRestore();
  });

  it("--title 만 주면 원본을 조회하지 않는다", async () => {
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--title",
      "새 제목",
    ]);

    expect(mocks.client.getWikiPage).not.toHaveBeenCalled();
    expect(mocks.client.updateWikiPageTitle).toHaveBeenCalledWith("wiki-1", "page-1", {
      subject: "새 제목",
    });
    stdout.mockRestore();
  });

  it("body 가 없는 페이지는 text/x-markdown 으로 폴백한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page(undefined));
    mocks.readBodyInput.mockResolvedValue("새 본문");
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--body",
      "새 본문",
    ]);

    expect(mocks.client.updateWikiPageContent).toHaveBeenCalledWith("wiki-1", "page-1", {
      body: { mimeType: "text/x-markdown", content: "새 본문" },
    });
    stdout.mockRestore();
  });

  it("$EDITOR 수정에서 조회한 페이지의 text/html 을 유지한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page("text/html"));
    mocks.openInEditor.mockImplementation(async (original: string) => original + "\n추가");
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync(["node", "dooray", "wiki", "edit", "my-wiki", "page-1"]);

    const request = mocks.client.updateWikiPage.mock.calls[0]?.[2];
    expect(request.body.mimeType).toBe("text/html");
    stdout.mockRestore();
  });
});

describe("wiki page edit --mime-type", () => {
  it("지정하면 기존 형식 대신 그 값으로 나간다", async () => {
    mocks.readBodyInput.mockResolvedValue("새 본문");
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--body",
      "새 본문",
      "--mime-type",
      "text/x-markdown",
    ]);

    expect(mocks.client.updateWikiPageContent).toHaveBeenCalledWith("wiki-1", "page-1", {
      body: { mimeType: "text/x-markdown", content: "새 본문" },
    });
    stdout.mockRestore();
  });

  it("--title 과 함께 지정해도 그 값으로 나간다", async () => {
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--title",
      "새 제목",
      "--body",
      "<p>새 본문</p>",
      "--mime-type",
      "text/html",
    ]);

    expect(mocks.client.updateWikiPage).toHaveBeenCalledWith("wiki-1", "page-1", {
      subject: "새 제목",
      body: { mimeType: "text/html", content: "<p>새 본문</p>" },
    });
    stdout.mockRestore();
  });

  it("단독 지정하면 $EDITOR 없이 기존 본문을 그대로 두고 형식만 바꾼다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page("text/html"));
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--mime-type",
      "text/x-markdown",
    ]);

    expect(mocks.openInEditor).not.toHaveBeenCalled();
    expect(mocks.readBodyInput).not.toHaveBeenCalled();
    expect(mocks.client.updateWikiPageContent).toHaveBeenCalledWith("wiki-1", "page-1", {
      body: { mimeType: "text/x-markdown", content: "기존 본문" },
    });
    stdout.mockRestore();
  });

  it("--title 과 함께 단독 지정하면 제목과 형식을 함께 바꾸고 본문은 유지한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page("text/x-markdown"));
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await program.parseAsync([
      "node",
      "dooray",
      "wiki",
      "edit",
      "my-wiki",
      "page-1",
      "--title",
      "새 제목",
      "--mime-type",
      "text/html",
    ]);

    expect(mocks.openInEditor).not.toHaveBeenCalled();
    expect(mocks.client.updateWikiPageTitle).not.toHaveBeenCalled();
    expect(mocks.client.updateWikiPage).toHaveBeenCalledWith("wiki-1", "page-1", {
      subject: "새 제목",
      body: { mimeType: "text/html", content: "기존 본문" },
    });
    stdout.mockRestore();
  });

  it("본문이 없는 페이지에 단독 지정하면 파라미터 오류로 중단한다", async () => {
    mocks.client.getWikiPage.mockResolvedValue(page());
    const program = await createCommandTree();
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    await expect(
      program.parseAsync([
        "node",
        "dooray",
        "wiki",
        "edit",
        "my-wiki",
        "page-1",
        "--mime-type",
        "text/html",
      ]),
    ).rejects.toThrow(/본문이 없는 페이지/);

    expect(mocks.client.updateWikiPage).not.toHaveBeenCalled();
    expect(mocks.client.updateWikiPageContent).not.toHaveBeenCalled();
    stdout.mockRestore();
  });

  it("허용하지 않는 값이면 Commander 가 거부한다", async () => {
    const program = await createCommandTree();
    exitOverrideAll(program);

    await expect(
      program.parseAsync([
        "node",
        "dooray",
        "wiki",
        "edit",
        "my-wiki",
        "page-1",
        "--body",
        "새 본문",
        "--mime-type",
        "markdown",
      ]),
    ).rejects.toThrow(/Allowed choices/);
    expect(mocks.client.updateWikiPageContent).not.toHaveBeenCalled();
  });
});

describe("wiki page edit 웹 방식의 본문 형식", () => {
  it("대화형 편집은 기존 형식이 text/x-markdown 이 아니면 편집기를 열기 전에 종료 코드 3 으로 끝난다", async () => {
    mocks.getConfigOrThrow.mockResolvedValue({ apiKey: "", baseUrl: "https://api.dooray.com", authMode: "web", tenantName: "my-org", sessionCookie: "fake-session" });
    const body = { header: { isSuccessful: true, resultCode: 0, resultMessage: "" }, result: { content: { wikiId: "wiki-1", pageId: "page-1", version: 1, root: false, subject: "제목", body: { mimeType: "text/html", content: "<p>x</p>" }, files: [], images: [] } } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
    const program = await createCommandTree();
    await expect(program.parseAsync(["node", "dooray", "wiki", "edit", "my-wiki", "page-1"])).rejects.toMatchObject({ exitCode: 3 });
    expect(mocks.openInEditor).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

/** 편집기, `--body`, `--body-file` 세 방법. 편집기는 frontmatter 의 본문만 갈아 끼운다. */
const BODY_SOURCES: [string, (body: string) => Promise<string[]>][] = [
  ["$EDITOR", async (body) => {
    mocks.openInEditor.mockImplementation(async (original: string) =>
      original.replace(/^(---\n[\s\S]*?\n---\n)[\s\S]*$/, (_all, head: string) => head + body));
    return [];
  }],
  ["--body", async (body) => ["--body", body]],
  ["--body-file", async (body) => {
    const dir = await mkdtemp(join(tmpdir(), "dooray-wiki-edit-"));
    const path = join(dir, "body.md");
    await writeFile(path, body, "utf-8");
    return ["--body-file", path];
  }],
];

async function runGuardedEdit(args: string[]): Promise<{ error: unknown; stdout: string; stderr: string }> {
  const actual = await vi.importActual<typeof import("@/body/body-input.js")>("@/body/body-input.js");
  mocks.readBodyInput.mockImplementation(actual.readBodyInput);
  const program = await createCommandTree();
  let stdout = "";
  let stderr = "";
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { stdout += String(chunk); return true; });
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => { stderr += String(chunk); return true; });
  let error: unknown;
  try {
    await program.parseAsync(["node", "dooray", "wiki", "edit", "my-wiki", "page-1", ...args]);
  } catch (e) {
    error = e;
  }
  out.mockRestore();
  err.mockRestore();
  return { error, stdout, stderr };
}

function existingPage(content: string, extra: Record<string, unknown> = {}): void {
  mocks.client.getWikiPage.mockResolvedValue({
    result: {
      ...page().result,
      body: { mimeType: "text/x-markdown", content },
      ...extra,
    },
  });
}

function expectNoWrite(): void {
  expect(mocks.client.updateWikiPage).not.toHaveBeenCalled();
  expect(mocks.client.updateWikiPageContent).not.toHaveBeenCalled();
  expect(mocks.client.updateWikiPageTitle).not.toHaveBeenCalled();
}

function writeCount(): number {
  return mocks.client.updateWikiPage.mock.calls.length + mocks.client.updateWikiPageContent.mock.calls.length;
}

describe.each(BODY_SOURCES)("wiki page edit %s 입력의 첨부 표시 확인", (_source, input) => {
  const originalIsTTY = process.stdin.isTTY;
  const oldBody = "설명\n![a.png](/wikis/wiki-1/files/900)";
  const images = [{ id: "100", attachFileId: "900", name: "a.png", size: 1 }];

  beforeEach(() => {
    process.stdin.isTTY = false;
  });
  afterEach(() => {
    process.stdin.isTTY = originalIsTTY;
  });

  it("인라인 이미지 표시를 뺀 본문은 저장하지 않고 종료 코드 3 으로 끝난다", async () => {
    existingPage(oldBody, { images });

    const { error, stderr } = await runGuardedEdit(await input("설명"));

    expect(error).toMatchObject({ exitCode: 3 });
    expect(stderr).toContain("/files/900");
    expectNoWrite();
  });

  it("일반 첨부 표시를 뺀 본문도 저장하지 않는다", async () => {
    existingPage("[a.zip](/files/100)", { files: [{ id: "100", name: "a.zip", size: 1 }] });

    const { error } = await runGuardedEdit(await input("설명"));

    expect(error).toMatchObject({ exitCode: 3 });
    expectNoWrite();
  });

  it("--no-confirm 이면 경고를 내고 저장한다", async () => {
    existingPage(oldBody, { images });

    const { error, stderr } = await runGuardedEdit([...(await input("설명")), "--no-confirm"]);

    expect(error).toBeUndefined();
    expect(stderr).toContain("/files/900");
    expect(writeCount()).toBe(1);
  });

  it("표시를 그대로 둔 본문은 경고 없이 저장한다", async () => {
    existingPage(oldBody, { images });

    const { error, stderr } = await runGuardedEdit(await input("새 설명\n![a.png](/wikis/wiki-1/files/900)"));

    expect(error).toBeUndefined();
    expect(stderr).not.toContain("attachment reference");
    expect(writeCount()).toBe(1);
  });
});

describe("wiki page edit 첨부 표시 확인과 함께 주는 옵션", () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    process.stdin.isTTY = false;
    existingPage("![a.png](/files/100)", { images: [{ id: "100", name: "a.png", size: 1 }] });
  });
  afterEach(() => {
    process.stdin.isTTY = originalIsTTY;
  });

  it.each([
    ["--mime-type", ["--mime-type", "text/x-markdown"]],
    ["--title", ["--title", "새 제목"]],
    ["--title 과 --mime-type", ["--title", "새 제목", "--mime-type", "text/x-markdown"]],
  ])("%s 을 함께 줘도 첨부 표시가 빠지면 저장하지 않는다", async (_name, extra) => {
    const { error } = await runGuardedEdit(["--body", "설명", ...extra]);

    expect(error).toMatchObject({ exitCode: 3 });
    expectNoWrite();
  });
});

describe.each(BODY_SOURCES)("wiki page edit %s 입력의 빈 본문 거부", (_source, input) => {
  it.each([
    ["빈", ""],
    ["공백뿐인", " \n\t\n"],
  ])("%s 본문은 저장하지 않고 종료 코드 3 으로 끝난다", async (_kind, body) => {
    existingPage("기존 본문");

    const { error } = await runGuardedEdit(await input(body));

    expect(error).toMatchObject({ exitCode: 3 });
    expectNoWrite();
  });
});

describe("wiki page edit 빈 본문 거부의 경계", () => {
  it("--title 과 빈 --body 를 함께 주면 제목도 바꾸지 않는다", async () => {
    existingPage("기존 본문");

    const { error } = await runGuardedEdit(["--title", "새 제목", "--body", ""]);

    expect(error).toMatchObject({ exitCode: 3 });
    expectNoWrite();
  });

  it("편집기를 바꾸지 않고 닫으면 본문이 비어 있어도 변경사항 없음으로 끝난다", async () => {
    existingPage("");
    mocks.openInEditor.mockImplementation(async (original: string) => original);

    const { error, stdout } = await runGuardedEdit([]);

    expect(error).toBeUndefined();
    expect(stdout).toContain("변경사항 없음");
    expectNoWrite();
  });

  it("본문이 빈 페이지는 편집기에서 제목만 고쳐 저장할 수 있다", async () => {
    existingPage("");
    mocks.openInEditor.mockImplementation(async (original: string) => original.replace("기존 제목", "새 제목"));

    const { error } = await runGuardedEdit([]);

    expect(error).toBeUndefined();
    expect(mocks.client.updateWikiPage).toHaveBeenCalledWith("wiki-1", "page-1", {
      subject: "새 제목",
      body: { mimeType: "text/x-markdown", content: "" },
    });
  });

  it("본문이 빈 페이지도 --mime-type 만으로 형식을 바꾼다", async () => {
    existingPage("");

    const { error } = await runGuardedEdit(["--mime-type", "text/html"]);

    expect(error).toBeUndefined();
    expect(mocks.client.updateWikiPageContent).toHaveBeenCalledWith("wiki-1", "page-1", {
      body: { mimeType: "text/html", content: "" },
    });
  });
});
