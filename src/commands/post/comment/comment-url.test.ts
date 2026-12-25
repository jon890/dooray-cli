import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

const client = vi.hoisted(() => ({
  getPostStandalone: vi.fn(),
  getPostComment: vi.fn(),
  updatePostComment: vi.fn(),
  deletePostComment: vi.fn(),
  addPostCommentReaction: vi.fn(),
  getPostFiles: vi.fn(),
  uploadPostFile: vi.fn(),
  downloadPostFile: vi.fn(),
  deletePostFile: vi.fn(),
}));

vi.mock("@/config/store.js", () => ({ getConfigOrThrow: vi.fn().mockResolvedValue({}) }));
vi.mock("@/api/dooray-client.js", () => ({ createClient: () => client }));
vi.mock("@/commands/web-support.js", () => ({
  runWebOnlyCommand: (_command: Command, run: (api: typeof client) => Promise<void>) => run(client),
}));
vi.mock("@/resolvers/me.js", () => ({ ensureMe: vi.fn().mockResolvedValue({ orgId: "org-1" }) }));
vi.mock("@/utils/download-target.js", () => ({
  checkOutputFile: vi.fn(),
  saveDownload: vi.fn().mockResolvedValue("./report.pdf"),
}));
vi.mock("@/utils/spinner.js", () => ({ startSpinner: vi.fn(), stopSpinner: vi.fn() }));

const postUrl = "https://example.dooray.com/project/tasks/123";
const commentId = "456";
const commentUrl = `${postUrl}#comment-${commentId}`;
const commentTarget = ["project-1", "123", commentId];

async function run(command: string, args: string[]): Promise<void> {
  vi.resetModules();
  const { postCommentCommand } = await import("./index.js");
  const program = new Command().option("--json");
  const post = new Command("post").addCommand(postCommentCommand);
  program.addCommand(post);
  await program.parseAsync(["post", "comment", ...command.split(" "), ...args, "--json"], { from: "user" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  client.getPostStandalone.mockResolvedValue({
    result: { id: "123", number: 42, project: { id: "project-1", code: "my-project" } },
  });
  client.getPostComment.mockResolvedValue({
    result: {
      id: commentId,
      body: { mimeType: "text/x-markdown", content: "[report.pdf](/files/file-1)" },
      files: [],
    },
  });
  client.getPostFiles.mockResolvedValue({ result: [] });
  client.uploadPostFile.mockResolvedValue({ result: { id: "file-2" } });
  client.downloadPostFile.mockResolvedValue({ buffer: Buffer.from("file"), fileName: "report.pdf" });
});

afterEach(() => vi.restoreAllMocks());

describe.each([
  { command: "get", options: [], operation: client.getPostComment, target: commentTarget },
  // 기존 본문의 파일 링크를 남긴다. 빠지면 첨부 표시 확인에 걸려 대상 해석까지 보지 못한다.
  { command: "edit", options: ["--body", "수정한 댓글 [report.pdf](/files/file-1)"],operation: client.updatePostComment, target: commentTarget },
  { command: "delete", options: ["-y"], operation: client.deletePostComment, target: commentTarget },
  { command: "react", options: ["--emoji", "+1"], operation: client.addPostCommentReaction, target: commentTarget },
  { command: "file list", options: [], operation: client.getPostComment, target: commentTarget },
  { command: "file upload", options: ["--file", "report.pdf"], operation: client.updatePostComment, target: commentTarget },
  { command: "file download", options: ["--file-id", "file-1"], operation: client.downloadPostFile, target: ["project-1", "123", "file-1"] },
  { command: "file delete", options: ["--file-id", "file-1", "-y"], operation: client.updatePostComment, target: commentTarget },
])("post comment $command", ({ command, options, operation, target }) => {
  test.each([
    { scenario: "첫 인자의 댓글 주소만으로 대상을 찾는다", args: [commentUrl] },
    { scenario: "--url에 넣은 댓글 주소만으로 대상을 찾는다", args: ["--url", commentUrl] },
    { scenario: "--comment-id가 주소와 같으면 진행한다", args: [commentUrl, "--comment-id", commentId] },
    { scenario: "주소 다음 위치 인자의 댓글 ID가 같으면 진행한다", args: [commentUrl, commentId] },
    { scenario: "--url과 함께 준 위치 인자의 댓글 ID가 같으면 진행한다", args: ["--url", commentUrl, commentId] },
    { scenario: "앵커 없는 업무 주소와 --comment-id도 계속 처리한다", args: ["--url", postUrl, "--comment-id", commentId] },
  ])("$scenario", async ({ args }) => {
    await run(command, [...args, ...options]);

    expect(client.getPostStandalone).toHaveBeenCalledExactlyOnceWith("123");
    expect(operation).toHaveBeenCalledOnce();
    expect(operation.mock.lastCall?.slice(0, target.length)).toEqual(target);
  });

  test.each([
    { scenario: "--comment-id가 주소와 다르면 API 호출 전에 멈춘다", args: [commentUrl, "--comment-id", "789"] },
    { scenario: "주소 다음 위치 인자의 댓글 ID가 다르면 API 호출 전에 멈춘다", args: [commentUrl, "789"] },
    { scenario: "--url과 함께 준 위치 인자의 댓글 ID가 다르면 API 호출 전에 멈춘다", args: ["--url", commentUrl, "789"] },
    { scenario: "옵션의 댓글 ID만 일치해도 위치 인자의 ID가 다르면 멈춘다", args: ["--url", commentUrl, "789", "--comment-id", commentId] },
    { scenario: "앵커 없는 업무 주소에 댓글 ID를 생략하면 계속 오류를 낸다", args: ["--url", postUrl] },
  ])("$scenario", async ({ args }) => {
    await expect(run(command, [...args, ...options])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });

    expect(client.getPostStandalone).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });
});

test.each([
  { command: "delete", options: [] },
  { command: "file delete", options: ["--file-id", "file-1"] },
])("$command 는 비대화형 실행에서 -y 없이 댓글 주소를 줘도 삭제하지 않는다", async ({ command, options }) => {
  const originalTty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
  try {
    await expect(run(command, [commentUrl, ...options])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect(client.getPostStandalone).not.toHaveBeenCalled();
    expect(client.deletePostComment).not.toHaveBeenCalled();
    expect(client.deletePostFile).not.toHaveBeenCalled();
  } finally {
    if (originalTty) Object.defineProperty(process.stdin, "isTTY", originalTty);
    else Reflect.deleteProperty(process.stdin, "isTTY");
  }
});
