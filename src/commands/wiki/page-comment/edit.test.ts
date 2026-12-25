import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  resolveWikiPageInput: vi.fn(),
  openInEditor: vi.fn(),
  client: {
    getWikiPageComment: vi.fn(),
    updateWikiPageComment: vi.fn(),
  },
}));

vi.mock("../../../config/store.js", () => ({
  getConfigOrThrow: mocks.getConfigOrThrow,
}));

vi.mock("../../../api/client.js", () => ({
  DoorayApiClient: vi.fn(function MockDoorayApiClient() {
    return mocks.client;
  }),
}));

vi.mock("../../../resolvers/wiki-page-input.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../resolvers/wiki-page-input.js")>();
  return { ...actual, resolveWikiPageInput: mocks.resolveWikiPageInput };
});

vi.mock("../../../editor/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../editor/index.js")>();
  return { ...actual, openInEditor: mocks.openInEditor };
});

vi.mock("../../../utils/spinner.js", () => ({
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
}));

/** 편집기, `--body`, `--body-file` 세 방법. */
const BODY_SOURCES: [string, (body: string) => Promise<string[]>][] = [
  ["$EDITOR", async (body) => { mocks.openInEditor.mockResolvedValue(body); return []; }],
  ["--body", async (body) => ["--body", body]],
  ["--body-file", async (body) => {
    const dir = await mkdtemp(join(tmpdir(), "dooray-wiki-comment-edit-"));
    const path = join(dir, "body.md");
    await writeFile(path, body, "utf-8");
    return ["--body-file", path];
  }],
];

async function runEdit(args: string[]): Promise<{ error: unknown; stdout: string; stderr: string }> {
  vi.resetModules();
  const { wikiPageCommentEditCommand } = await import("./edit.js");
  const program = new Command().name("dooray").addCommand(wikiPageCommentEditCommand);
  let stdout = "";
  let stderr = "";
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { stdout += String(chunk); return true; });
  const err = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => { stderr += String(chunk); return true; });
  let error: unknown;
  try {
    await program.parseAsync(["node", "dooray", "edit", "my-wiki", "page-1", "comment-1", ...args]);
  } catch (e) {
    error = e;
  }
  out.mockRestore();
  err.mockRestore();
  return { error, stdout, stderr };
}

function existingComment(content: string): void {
  mocks.client.getWikiPageComment.mockResolvedValue({
    result: { id: "comment-1", body: { mimeType: "text/x-markdown", content } },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfigOrThrow.mockResolvedValue({
    apiKey: "test-api-key",
    baseUrl: "https://example.dooray.com",
  });
  mocks.resolveWikiPageInput.mockResolvedValue({ wikiId: "wiki-1", pageId: "page-1" });
  mocks.client.updateWikiPageComment.mockResolvedValue({});
  existingComment("기존 댓글");
});

describe.each(BODY_SOURCES)("wiki page comment edit %s 입력", (_source, input) => {
  it.each([
    ["빈", ""],
    ["공백뿐인", " \n\t\n"],
  ])("%s 본문은 저장하지 않고 종료 코드 3 으로 끝난다", async (_kind, body) => {
    const { error } = await runEdit(await input(body));

    expect(error).toMatchObject({ exitCode: 3 });
    expect(mocks.client.updateWikiPageComment).not.toHaveBeenCalled();
  });

  it("내용이 있는 본문은 저장한다", async () => {
    const { error } = await runEdit(await input("수정한 댓글"));

    expect(error).toBeUndefined();
    expect(mocks.client.updateWikiPageComment).toHaveBeenCalledWith("wiki-1", "page-1", "comment-1", {
      body: { content: "수정한 댓글" },
    });
  });
});

describe("wiki page comment edit 편집기", () => {
  it.each([
    ["내용이 있는", "기존 댓글"],
    ["본문이 빈", ""],
  ])("%s 댓글을 바꾸지 않고 닫으면 변경 사항 없음으로 끝난다", async (_kind, content) => {
    existingComment(content);
    mocks.openInEditor.mockImplementation(async (seed: string) => seed);

    const { error, stdout } = await runEdit([]);

    expect(error).toBeUndefined();
    expect(stdout).toContain("변경 사항이 없습니다.");
    expect(mocks.client.updateWikiPageComment).not.toHaveBeenCalled();
  });
});

describe.each(BODY_SOURCES)("wiki page comment edit %s 입력의 첨부 표시 확인", (_source, input) => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    process.stdin.isTTY = false;
  });
  afterEach(() => {
    process.stdin.isTTY = originalIsTTY;
  });

  it.each([
    ["위키 인라인 이미지", "![a.png](/wikis/wiki-1/files/900)", "900"],
    ["위키 일반 파일", "[b.pdf](/wikis/wiki-1/files/901)", "901"],
    ["dooray:// 파일 링크", "[c.zip](dooray://org-1/files/902)", "902"],
    ["/files 링크", "![d.png](/files/903)", "903"],
  ])("%s 표시를 뺀 본문은 저장하지 않고 종료 코드 3 으로 끝난다", async (_kind, reference, id) => {
    existingComment(`설명\n${reference}`);

    const { error, stderr } = await runEdit(await input("설명"));

    expect(error).toMatchObject({ exitCode: 3 });
    expect(stderr).toContain(`/files/${id}`);
    expect(mocks.client.updateWikiPageComment).not.toHaveBeenCalled();
  });

  it("--no-confirm 이면 빠지는 파일 이름을 경고하고 저장한다", async () => {
    existingComment("설명\n![a.png](/wikis/wiki-1/files/900)");

    const { error, stderr } = await runEdit([...(await input("설명")), "--no-confirm"]);

    expect(error).toBeUndefined();
    expect(stderr).toContain("/files/900  ← a.png");
    expect(mocks.client.updateWikiPageComment).toHaveBeenCalledOnce();
  });

  it("표시를 그대로 둔 본문은 경고 없이 저장한다", async () => {
    existingComment("설명\n![a.png](/wikis/wiki-1/files/900)");

    const { error, stderr } = await runEdit(await input("새 설명\n![a.png](/wikis/wiki-1/files/900)"));

    expect(error).toBeUndefined();
    expect(stderr).toBe("");
    expect(mocks.client.updateWikiPageComment).toHaveBeenCalledOnce();
  });
});
