import { beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { EXIT_PARAM_ERROR } from "../../../utils/exit-codes.js";

const mocks = vi.hoisted(() => ({
  getConfigOrThrow: vi.fn(),
  resolvePostInput: vi.fn(),
  readBodyInputOrNull: vi.fn(),
  openInEditor: vi.fn(),
  ensureMe: vi.fn(),
  resolveMember: vi.fn(),
  buildMemberNameMap: vi.fn(),
  resolveTaskLinks: vi.fn(),
  startSpinner: vi.fn(),
  stopSpinner: vi.fn(),
  client: {
    createPostComment: vi.fn(),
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

vi.mock("../../../resolvers/post-input.js", () => ({
  resolvePostInput: mocks.resolvePostInput,
}));

vi.mock("@/body/body-input.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/body/body-input.js")>();
  return { ...actual, readBodyInputOrNull: mocks.readBodyInputOrNull };
});

vi.mock("../../../editor/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../editor/index.js")>();
  return { ...actual, openInEditor: mocks.openInEditor };
});

vi.mock("../../../resolvers/me.js", () => ({
  ensureMe: mocks.ensureMe,
}));

vi.mock("../../../resolvers/member.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../resolvers/member.js")>();
  return {
    ...actual,
    resolveMember: mocks.resolveMember,
    buildMemberNameMap: mocks.buildMemberNameMap,
  };
});

vi.mock("../../../resolvers/task-link.js", () => ({
  resolveTaskLinks: mocks.resolveTaskLinks,
}));

vi.mock("../../../utils/spinner.js", () => ({
  startSpinner: mocks.startSpinner,
  stopSpinner: mocks.stopSpinner,
}));


async function createCommandTree(): Promise<Command> {
  vi.resetModules();
  const { commentAddCommand } = await import("./add.js");
  const program = new Command()
    .name("dooray")
    .option("--json", "JSON 형식으로 출력")
    .option("--quiet", "ID만 출력");
  const postCommand = new Command("post");
  const commentCommand = new Command("comment");
  commentCommand.addCommand(commentAddCommand);
  postCommand.addCommand(commentCommand);
  program.addCommand(postCommand);
  return program;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfigOrThrow.mockResolvedValue({ apiKey: "k", baseUrl: "https://example.dooray.com" });
  mocks.resolvePostInput.mockResolvedValue({
    projectId: "project-1",
    postId: "post-1",
    postNumber: 42,
    projectCode: "my-project",
  });
  mocks.client.createPostComment.mockResolvedValue({ result: { id: "comment-1" } });
  mocks.readBodyInputOrNull.mockResolvedValue("새 댓글");
});

async function run(...args: string[]): Promise<string> {
  const program = await createCommandTree();
  const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  try {
    await program.parseAsync(["node", "dooray", ...args]);
    return stdout.mock.calls.map((c) => String(c[0])).join("");
  } finally {
    stdout.mockRestore();
  }
}

const base = ["post", "comment", "add", "--id", "post-1"];

describe("post comment add 출력", () => {
  it("--json 은 API 응답 result 를 그대로 낸다 (명령 앞에 둔 경우)", async () => {
    const out = await run("--json", ...base, "--body", "새 댓글");
    expect(JSON.parse(out)).toEqual({ id: "comment-1" });
  });

  it("--json 은 명령 뒤에 둬도 같다", async () => {
    const out = await run(...base, "--body", "새 댓글", "--json");
    expect(JSON.parse(out)).toEqual({ id: "comment-1" });
  });

  it("--quiet 은 댓글 id 만 낸다", async () => {
    const out = await run(...base, "--body", "새 댓글", "--quiet");
    expect(out).toBe("comment-1\n");
  });

  it("정상 등록은 본문을 그대로 보낸다", async () => {
    await run(...base, "--body", "새 댓글");
    expect(mocks.client.createPostComment).toHaveBeenCalledWith("project-1", "post-1", {
      body: { mimeType: "text/x-markdown", content: "새 댓글" },
    });
  });
});

describe("post comment add 빈 본문 거부", () => {
  it.each([["빈 문자열", ""], ["공백뿐", "  \n\t "]])("%s 는 API 를 부르지 않고 EXIT_PARAM_ERROR 로 끝난다", async (_n, text) => {
    mocks.readBodyInputOrNull.mockResolvedValue(text);
    await expect(run(...base, "--body", text)).rejects.toMatchObject({
      exitCode: EXIT_PARAM_ERROR,
    });
    expect(mocks.client.createPostComment).not.toHaveBeenCalled();
    expect(mocks.resolvePostInput).not.toHaveBeenCalled();
  });

  it("$EDITOR 가 빈 본문을 돌려줘도 거부한다", async () => {
    mocks.readBodyInputOrNull.mockResolvedValue(null);
    mocks.openInEditor.mockResolvedValue("  \n");
    await expect(run(...base)).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect(mocks.client.createPostComment).not.toHaveBeenCalled();
  });
});

describe("post comment add 업무 링크 검사", () => {
  const ORG = "1234567890123456789";
  const POST = "9876543210987654321";
  const broken = `[my-project/505 [MOD] 한도](dooray://${ORG}/tasks/${POST} "working")`;

  beforeEach(() => {
    mocks.ensureMe.mockResolvedValue({ id: "me", name: "me", orgId: ORG });
    Object.assign(mocks.client, {
      getPostStandalone: vi.fn().mockResolvedValue({
        result: { id: POST, project: { id: "p", code: "my-project" }, number: 505, subject: "[MOD] 한도", workflowClass: "working" },
      }),
    });
    mocks.readBodyInputOrNull.mockResolvedValue(broken);
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  it("표시 글 대괄호가 있으면 등록하지 않고 종료 코드 7 로 멈춘다", async () => {
    await expect(run(...base, "--body", broken)).rejects.toMatchObject({ exitCode: 7 });
    expect(mocks.client.createPostComment).not.toHaveBeenCalled();
  });

  it("--fix-links 면 고친 본문으로 등록한다", async () => {
    await run(...base, "--body", broken, "--fix-links");
    expect(mocks.client.createPostComment).toHaveBeenCalledWith("project-1", "post-1", {
      body: {
        mimeType: "text/x-markdown",
        content: `[my-project/505 &#91;MOD&#93; 한도](dooray://${ORG}/tasks/${POST} "working")`,
      },
    });
  });

  it("--no-link-check 면 본문 그대로 등록한다", async () => {
    await run(...base, "--body", broken, "--no-link-check");
    expect(mocks.client.createPostComment).toHaveBeenCalledWith("project-1", "post-1", {
      body: { mimeType: "text/x-markdown", content: broken },
    });
  });
  it("--link-task 로 만든 링크의 업무는 검사에서 다시 조회하지 않는다", async () => {
    mocks.resolveTaskLinks.mockResolvedValue([
      { projectCode: "my-project", number: 505, postId: POST, subject: "[MOD] 한도", workflowClass: "working" },
    ]);
    mocks.readBodyInputOrNull.mockResolvedValue("본문");
    await run(...base, "--body", "본문", "--link-task", POST);
    const getPost = (mocks.client as unknown as { getPostStandalone: ReturnType<typeof vi.fn> }).getPostStandalone;
    expect(getPost).not.toHaveBeenCalled();
    expect(mocks.client.createPostComment).toHaveBeenCalledWith("project-1", "post-1", {
      body: {
        mimeType: "text/x-markdown",
        content: `본문\n\n[my-project/505 &#91;MOD&#93; 한도](dooray://${ORG}/tasks/${POST} "working")`,
      },
    });
  });
});
