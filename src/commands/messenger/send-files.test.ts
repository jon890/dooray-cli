import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";
import { guardWebCommand } from "@/commands/web-support.js";
import { shellQuote } from "@/utils/command-hint.js";

const { getConfig, getConfigOrThrow, openInEditor } = vi.hoisted(() => ({
  getConfig: vi.fn(),
  getConfigOrThrow: vi.fn(),
  openInEditor: vi.fn(),
}));
vi.mock("@/config/store.js", () => ({ getConfig, getConfigOrThrow, warnConfigFileSecurity: vi.fn() }));
vi.mock("@/editor/index.js", () => ({ openInEditor }));
vi.mock("@/utils/spinner.js", () => ({ startSpinner: vi.fn(), stopSpinner: vi.fn() }));

const channelId = "1234567890123456789";
const otherChannelId = "9876543210987654321";
const webOrigin = "https://my-org.dooray.com";
const config = { authMode: "api-key", baseUrl: "https://api.dooray.com", tenantName: "my-org", sessionCookie: "fake-session", apiKey: "fake-key" };
const sent = (content: unknown) => Response.json({ header: { isSuccessful: true }, result: { content } });
const uploadPath = (id = channelId) => `/messenger/v1/api/channel/${id}/file`;
const target = ["channel-send", "--channel", channelId];
const fileInfo = { id: "file-1", title: "보고서.html", fileName: "보고서.html", fileSize: 3, mimeType: "text/html" };
const reply = vi.fn<(request: Request) => Promise<Response>>();
const calls = () => reply.mock.calls.map(([request]) => new URL(request.url).pathname);

let folder: string;
let report: string;
let empty: string;
let stdout: MockInstance<typeof process.stdout.write>;

beforeEach(async () => {
  getConfig.mockReset().mockResolvedValue({ state: "ok", config });
  getConfigOrThrow.mockReset().mockResolvedValue(config);
  openInEditor.mockReset().mockResolvedValue("편집기에서 쓴 글");
  reply.mockReset();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => reply(new Request(input, init)));
  stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  folder = await mkdtemp(join(tmpdir(), "dooray-messenger-send-"));
  report = join(folder, "보고서.html");
  empty = join(folder, "empty.unknown");
  await writeFile(report, "abc");
  await writeFile(empty, "");
});

afterEach(async () => {
  stdout.mockRestore();
  vi.unstubAllGlobals();
  await rm(folder, { recursive: true, force: true });
});

async function run(argv: string[], output?: "--json" | "--quiet") {
  vi.resetModules();
  const { messengerCommand } = await import("./index.js");
  const program = new Command().name("dooray").option("--json").option("--quiet").exitOverride();
  program.hook("preAction", (_program, command) => guardWebCommand(command, async () => "api-key"));
  program.addCommand(messengerCommand);
  await program.parseAsync([...(output ? [output] : []), "messenger", ...argv], { from: "user" });
}

test("글, HTML 파일, 빈 파일을 순서대로 웹 세션으로 보내고 JSON에 메시지와 첨부 정보를 출력한다", async () => {
  // 실제 웹 응답처럼 큰 ID를 JSON 정수로 넣는다.
  reply.mockResolvedValueOnce(sent({ id: "text-1", channelId }))
    .mockResolvedValueOnce(new Response(
      `{"header":{"isSuccessful":true},"result":{"content":{"id":${channelId},"channelId":${channelId},"file":${JSON.stringify(fileInfo)}}}}`,
      { headers: { "Content-Type": "application/json" } },
    ))
    .mockResolvedValueOnce(sent({ id: "log-2", channelId, file: { id: "file-2", title: "empty.unknown", fileName: "empty.unknown", fileSize: 0, mimeType: "application/octet-stream" } }));

  await run([...target, "--body", "검증 결과", "--file", report, "--file", empty], "--json");

  expect(calls()).toEqual([`/messenger/v1/api/channelLogs/${channelId}`, uploadPath(), uploadPath()]);
  expect(getConfig).toHaveBeenCalledWith({ sessionOnly: true });
  expect(getConfigOrThrow).not.toHaveBeenCalled();
  for (const [request] of reply.mock.calls) {
    expect(new URL(request.url).origin).toBe(webOrigin);
    expect(request.method).toBe("POST");
    expect(request.headers.get("Cookie")).toBe("SESSION=fake-session");
    expect(request.headers.has("Authorization")).toBe(false);
  }
  expect(await reply.mock.calls[0]![0].json()).toMatchObject({ text: "검증 결과" });
  const first = await reply.mock.calls[1]![0].formData();
  const second = await reply.mock.calls[2]![0].formData();
  expect([...first.keys()]).toEqual(["attach", "fileName", "mimeType", "token"]);
  expect(first.get("fileName")).toBe(fileInfo.fileName);
  expect(first.get("mimeType")).toBe("text/html");
  expect(first.get("token")).toMatch(/^[0-9a-f-]{36}$/);
  expect(second.get("token")).not.toBe(first.get("token"));
  const attach = first.get("attach") as File;
  expect(attach.name).toBe(fileInfo.fileName);
  expect(await attach.text()).toBe("abc");
  expect(second.get("mimeType")).toBe("application/octet-stream");
  expect((second.get("attach") as File).size).toBe(0);
  expect(JSON.parse(String(stdout.mock.lastCall?.[0]))).toEqual([
    { id: "text-1", channelId },
    { id: channelId, channelId, file: fileInfo },
    { id: "log-2", channelId, file: { id: "file-2", title: "empty.unknown", fileName: "empty.unknown", fileSize: 0, mimeType: "application/octet-stream" } },
  ]);
});

test("웹 방식에서 같은 파일을 두 번 주면 편집기를 열지 않고 두 번 보낸다", async () => {
  getConfig.mockResolvedValue({ state: "ok", config: { ...config, authMode: "web" } });
  reply.mockResolvedValueOnce(sent({ id: "log-1", channelId, file: fileInfo }))
    .mockResolvedValueOnce(sent({ id: "log-2", channelId, file: fileInfo }));
  await run([...target, "--file", report, "--file", report], "--quiet");
  expect(openInEditor).not.toHaveBeenCalled();
  expect(calls()).toEqual([uploadPath(), uploadPath()]);
  expect(stdout.mock.calls.map(([text]) => text).join("")).toBe("log-1\nlog-2\n");
});

test.each([
  ["없는 경로", (): string => join(folder, "missing.txt")],
  ["폴더", (): string => folder],
  ["표준 입력", (): string => "-"],
] as const)("%s가 파일 목록에 있으면 대화방을 조회하기 전에 거절한다", async (_label, invalid) => {
  const path = invalid();
  await expect(run(["channel-send", "--channel", "팀 대화방", "--file", report, "--file", path]))
    .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining(JSON.stringify(path)) });
  expect(getConfig).not.toHaveBeenCalled();
  expect(reply).not.toHaveBeenCalled();
  expect(stdout).not.toHaveBeenCalled();
});

test.each([413, 401])("두 번째 파일 요청이 HTTP %i로 실패하면 남은 파일을 보내지 않고 이미 보낸 로그를 알린다", async (status) => {
  reply.mockResolvedValueOnce(sent({ id: "text-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "log-1", channelId, file: fileInfo }))
    .mockResolvedValueOnce(Response.json({ header: { isSuccessful: false, resultMessage: "서버가 파일을 거절했습니다." } }, { status }));
  const expected = status === 401 ? "dooray config set session-cookie -" : "서버가 파일을 거절했습니다.";
  const result = run([...target, "--body", "검증 결과", "--file", report, "--file", empty, "--file", report], "--json");
  await expect(result)
    .rejects.toMatchObject({
      exitCode: status === 401 ? 3 : 1,
      message: expect.stringContaining('보낸 메시지 log-id: text-1, log-1\n보내지 못한 파일: "empty.unknown", "보고서.html"'),
    });
  await expect(result).rejects.toThrow(expected);
  expect(calls()).toEqual([`/messenger/v1/api/channelLogs/${channelId}`, uploadPath(), uploadPath()]);
  expect(stdout).not.toHaveBeenCalled();
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")("읽기 권한이 없는 파일이 있으면 대화방을 조회하기 전에 거절한다", async () => {
  await chmod(empty, 0o000);
  await expect(run(["channel-send", "--channel", "팀 대화방", "--file", report, "--file", empty]))
    .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining(empty) });
  expect(reply).not.toHaveBeenCalled();
  expect(stdout).not.toHaveBeenCalled();
});

test("대화방을 조회할 때 세션이 이미 만료돼 있으면 쿠키 저장 방법을 안내한다", async () => {
  reply.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: "/auth/signin" } }));
  await expect(run(["channel-send", "--channel", "팀 대화방", "--file", report]))
    .rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("dooray config set session-cookie -") });
  expect(calls()).toEqual(["/messenger/v3/api/members/me/favorites"]);
  expect(stdout).not.toHaveBeenCalled();
});

test.each(["api-key", "web"])("%s 방식에서 세션이 없으면 설정 방법을 안내하고 전송하지 않는다", async (authMode) => {
  getConfig.mockResolvedValue({ state: "ok", config: { ...config, authMode, sessionCookie: undefined } });
  await expect(run([...target, "--file", report])).rejects.toMatchObject({
    exitCode: 3, message: expect.stringContaining("dooray config set session-cookie -"),
  });
  expect(reply).not.toHaveBeenCalled();
});

test("웹 주소를 정할 수 없으면 설정 방법을 안내하고 전송하지 않는다", async () => {
  getConfig.mockResolvedValue({ state: "ok", config: { ...config, tenantName: "example" } });
  await expect(run([...target, "--file", report])).rejects.toMatchObject({
    exitCode: 4, message: expect.stringContaining("dooray setup"),
  });
  expect(reply).not.toHaveBeenCalled();
});

test.each([
  ["자신", "self", channelId],
  ["상대", "peer", otherChannelId],
] as const)("%s에게 파일만 보낼 때는 이메일로 멤버를 찾아 기존 대화방에 전송한다", async (_label, memberId, expectedChannelId) => {
  reply.mockResolvedValueOnce(Response.json({
    header: { isSuccessful: true }, result: { contents: [{ id: memberId, name: "테스트 사용자" }], totalCount: 1 },
  })).mockResolvedValueOnce(sent({ channels: [
    { channelId, orgId: "org-1", type: "me" },
    { channelId: otherChannelId, orgId: "org-1", type: "direct", members: ["self", "peer"] },
  ] })).mockResolvedValueOnce(sent({ id: "self" }))
    .mockResolvedValueOnce(sent({ id: "log-1", channelId: expectedChannelId, file: fileInfo }));

  await run(["send", "--to", "user@example.com", "--file", report]);

  expect(calls()).toEqual(["/v2/wapi/members", "/messenger/v3/api/members/me/favorites", "/messenger/v1/api/members/me", uploadPath(expectedChannelId)]);
  expect(openInEditor).not.toHaveBeenCalled();
  expect(stdout).toHaveBeenCalledExactlyOnceWith("메시지를 전송했습니다 (log-id: log-1)\n");
});

test("받는 사람과 기존 1:1 대화방이 없으면 먼저 대화를 시작하라고 안내한다", async () => {
  reply.mockResolvedValueOnce(Response.json({
    header: { isSuccessful: true }, result: { contents: [{ id: "peer", name: "테스트 사용자" }], totalCount: 1 },
  })).mockResolvedValueOnce(sent({ channels: [] })).mockResolvedValueOnce(sent({ id: "self" }));

  await expect(run(["send", "--to", "user@example.com", "--file", report, "--body", "검증 결과"]))
    .rejects.toMatchObject({ exitCode: 3, message: expect.stringMatching(/웹 세션.*1:1 대화/) });
  expect(reply.mock.calls.map(([request]) => request.method)).toEqual(["GET", "GET", "GET"]);
  expect(stdout).not.toHaveBeenCalled();
});

const threadId = "thread-1";
const threadTarget = ["thread-send", "--channel", channelId];
const htmlFile = { id: "file-1", title: "보고서.html", fileName: "보고서.html", fileSize: 3, mimeType: "text/html" };
const emptyFile = { id: "file-2", title: "empty.unknown", fileName: "empty.unknown", fileSize: 0, mimeType: "application/octet-stream" };

function threadOpened() {
  return [
    sent({ id: "member-1" }),
    sent({ channelId: threadId }),
  ] as const;
}

test("대화방 글, 스레드 첫 글, 파일 둘을 웹 세션으로 순서대로 보내고 JSON 배열로 출력한다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(threadOpened()[0])
    .mockResolvedValueOnce(threadOpened()[1])
    .mockResolvedValueOnce(sent({ id: "thread-text-1", channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }))
    .mockResolvedValueOnce(sent({ id: "file-log-2", channelId: threadId, file: emptyFile }));

  await run([...threadTarget, "--body", "배포", "--thread-body", "첫 글", "--file", report, "--file", empty], "--json");

  expect(calls()).toEqual([
    `/messenger/v1/api/channelLogs/${channelId}`,
    "/messenger/v1/api/members/me",
    "/messenger/v1/api/thread-channels",
    `/messenger/v1/api/channelLogs/${threadId}`,
    uploadPath(threadId),
    uploadPath(threadId),
  ]);
  expect(calls().some((path) => path.includes("threads/create-and-send"))).toBe(false);
  for (const [request] of reply.mock.calls) expect(request.headers.has("Authorization")).toBe(false);
  expect(openInEditor).not.toHaveBeenCalled();
  expect(await reply.mock.calls[0]![0].json()).toMatchObject({ text: "배포" });
  expect(await reply.mock.calls[3]![0].json()).toMatchObject({ text: "첫 글" });
  expect(JSON.parse(String(stdout.mock.lastCall?.[0]))).toEqual([
    { id: "parent-1", channelId },
    { id: "thread-text-1", channelId: threadId },
    { id: "file-log-1", channelId: threadId, file: htmlFile },
    { id: "file-log-2", channelId: threadId, file: emptyFile },
  ]);
});

test("스레드 첫 글을 생략하면 대화방 글과 파일만 보낸다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }));

  await run([...threadTarget, "--body", "배포", "--file", report], "--json");

  expect(calls()).toEqual([
    `/messenger/v1/api/channelLogs/${channelId}`,
    "/messenger/v1/api/members/me",
    "/messenger/v1/api/thread-channels",
    uploadPath(threadId),
  ]);
  expect(JSON.parse(String(stdout.mock.lastCall?.[0]))).toEqual([
    { id: "parent-1", channelId },
    { id: "file-log-1", channelId: threadId, file: htmlFile },
  ]);
});

test("기존 로그에 스레드를 열면 부모 대화방에 글을 보내지 않고 quiet 은 스레드 채널 id 만 낸다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "thread-text-1", channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }));

  await run([...threadTarget, "--log", "1111111111111111111", "--body", "첫 글", "--file", report], "--quiet");

  expect(calls()).toEqual([
    "/messenger/v1/api/members/me",
    "/messenger/v1/api/thread-channels",
    `/messenger/v1/api/channelLogs/${threadId}`,
    uploadPath(threadId),
  ]);
  expect(calls().some((path) => path.includes(channelId))).toBe(false);
  expect(stdout.mock.calls.map(([text]) => text).join("")).toBe(`${threadId}\n`);
});

test("기존 로그에 파일만 주면 스레드에는 파일만 있고 편집기를 열지 않는다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }));

  await run([...threadTarget, "--log", "1111111111111111111", "--file", report]);

  expect(calls()).toEqual([
    "/messenger/v1/api/members/me",
    "/messenger/v1/api/thread-channels",
    uploadPath(threadId),
  ]);
  expect(openInEditor).not.toHaveBeenCalled();
});

test("파일만 주고 대화방 글과 로그가 없으면 요청 없이 거절한다", async () => {
  await expect(run([...threadTarget, "--file", report])).rejects.toMatchObject({
    exitCode: 3,
    message: "스레드를 달 대화방 글이 없습니다. --log 또는 --body 나 --body-file 을 지정하세요.",
  });
  expect(reply).not.toHaveBeenCalled();
  expect(getConfig).not.toHaveBeenCalled();
  expect(openInEditor).not.toHaveBeenCalled();
});

test("본문 파일은 대화방 글로 인정한다", async () => {
  const bodyPath = join(folder, "body.txt");
  await writeFile(bodyPath, "파일 본문");
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }));

  await run([...threadTarget, "--body-file", bodyPath, "--file", report], "--json");

  expect(await reply.mock.calls[0]![0].json()).toMatchObject({ text: "파일 본문" });
  expect(JSON.parse(String(stdout.mock.lastCall?.[0]))).toEqual([
    { id: "parent-1", channelId },
    { id: "file-log-1", channelId: threadId, file: htmlFile },
  ]);
});

test("공백만 있는 대화방 글은 요청 전에 거절한다", async () => {
  await expect(run([...threadTarget, "--body", "   ", "--file", report])).rejects.toMatchObject({
    exitCode: 3,
    message: "빈 메시지는 전송할 수 없습니다.",
  });
  expect(reply).not.toHaveBeenCalled();
  expect(getConfig).not.toHaveBeenCalled();
});

test("없는 파일 경로면 스레드 요청 없이 거절한다", async () => {
  const missing = join(folder, "missing.txt");
  await expect(run([...threadTarget, "--body", "배포", "--file", missing])).rejects.toMatchObject({
    exitCode: 3,
    message: expect.stringContaining(JSON.stringify(missing)),
  });
  expect(reply).not.toHaveBeenCalled();
  expect(getConfig).not.toHaveBeenCalled();
});

test("세션이 없으면 스레드 파일을 보내지 않고 저장 방법을 안내한다", async () => {
  getConfig.mockResolvedValue({ state: "ok", config: { ...config, sessionCookie: undefined } });
  await expect(run([...threadTarget, "--body", "배포", "--file", report])).rejects.toMatchObject({
    exitCode: 3,
    message: expect.stringContaining("dooray config set session-cookie -"),
  });
  expect(reply).not.toHaveBeenCalled();
});

test("테넌트를 정할 수 없으면 스레드 파일을 보내지 않고 설정을 안내한다", async () => {
  getConfig.mockResolvedValue({ state: "ok", config: { ...config, tenantName: "example" } });
  await expect(run([...threadTarget, "--body", "배포", "--file", report])).rejects.toMatchObject({
    exitCode: 4,
    message: expect.stringContaining("dooray setup"),
  });
  expect(reply).not.toHaveBeenCalled();
});

test("두 번째 파일 업로드가 거절되면 세 번째를 보내지 않고 남은 파일 예시를 낸다", async () => {
  const note = join(folder, "note.txt");
  await writeFile(note, "n");
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(sent({ id: "file-log-1", channelId: threadId, file: htmlFile }))
    .mockResolvedValueOnce(Response.json(
      { header: { isSuccessful: false, resultMessage: "서버가 파일을 거절했습니다." } },
      { status: 413 },
    ));

  const result = run([...threadTarget, "--body", "배포", "--file", report, "--file", empty, "--file", note], "--json");
  await expect(result).rejects.toMatchObject({
    exitCode: 1,
    message: expect.stringContaining('보낸 메시지 log-id: parent-1, file-log-1\n보내지 못한 파일: "empty.unknown", "note.txt"'),
  });
  await expect(result).rejects.toThrow("서버가 파일을 거절했습니다.");
  const message = await result.then(() => "", (error: Error) => error.message);
  expect(message).toContain(`스레드 채널 id: ${threadId}`);
  expect(message).toContain(`--channel '${threadId}'`);
  expect(message).toContain(`--file ${shellQuote(empty)}`);
  expect(message).toContain(`--file ${shellQuote(note)}`);
  expect(calls()).toEqual([
    `/messenger/v1/api/channelLogs/${channelId}`,
    "/messenger/v1/api/members/me",
    "/messenger/v1/api/thread-channels",
    uploadPath(threadId),
    uploadPath(threadId),
  ]);
  expect(stdout).not.toHaveBeenCalled();
});

test("재전송 예시의 스레드 채널 id 는 작은따옴표로 감싸고 안의 따옴표는 이스케이프한다", async () => {
  const hostile = "a'$(x)";
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: hostile }))
    .mockResolvedValueOnce(Response.json(
      { header: { isSuccessful: false, resultMessage: "인증이 필요합니다." } },
      { status: 401 },
    ));

  const message = await run([...threadTarget, "--body", "배포", "--file", report], "--json")
    .then(() => "", (error: Error) => error.message);
  expect(message).toContain("--channel 'a'\\''$(x)'");
  expect(message).not.toContain(`--channel "${hostile}"`);
});

test("재전송 예시의 파일 경로는 작은따옴표로 감싸 명령 치환이 실행되지 않는다", async () => {
  const hostilePath = join(folder, "report-$(printf injected).txt");
  await writeFile(hostilePath, "x");
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(Response.json(
      { header: { isSuccessful: false, resultMessage: "서버가 파일을 거절했습니다." } },
      { status: 413 },
    ));

  const message = await run([...threadTarget, "--body", "배포", "--file", hostilePath], "--json")
    .then(() => "", (error: Error) => error.message);
  expect(message).toContain(`--file ${shellQuote(hostilePath)}`);
  expect(message).not.toContain(`--file ${JSON.stringify(hostilePath)}`);
  expect(shellQuote(hostilePath)).toBe(`'${hostilePath}'`);
});

test("스레드를 연 뒤 업로드가 세션 만료면 남은 파일 예시와 저장 안내를 함께 낸다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(sent({ channelId: threadId }))
    .mockResolvedValueOnce(Response.json(
      { header: { isSuccessful: false, resultMessage: "인증이 필요합니다." } },
      { status: 401 },
    ));

  const result = run([...threadTarget, "--body", "배포", "--file", report], "--json");
  await expect(result).rejects.toMatchObject({
    exitCode: 3,
    message: expect.stringContaining(`보낸 메시지 log-id: parent-1\n보내지 못한 파일: "보고서.html"`),
  });
  const message = await result.then(() => "", (error: Error) => error.message);
  expect(message).toContain(`스레드 채널 id: ${threadId}`);
  expect(message).toContain(`--channel '${threadId}'`);
  expect(message).toContain(`--file ${shellQuote(report)}`);
  expect(message).toContain("dooray config set session-cookie -");
  expect(stdout).not.toHaveBeenCalled();
});

test("스레드 채널을 열지 못하면 파일을 올리지 않고 재시도 예시를 내지 않는다", async () => {
  reply.mockResolvedValueOnce(sent({ id: "parent-1", channelId }))
    .mockResolvedValueOnce(sent({ id: "member-1" }))
    .mockResolvedValueOnce(Response.json({ header: { isSuccessful: false, resultMessage: "스레드를 열지 못했습니다." } }));

  const result = run([...threadTarget, "--body", "배포", "--file", report], "--json");
  await expect(result).rejects.toMatchObject({
    exitCode: 1,
    message: expect.stringContaining("보낸 메시지 log-id: parent-1"),
  });
  const message = await result.then(() => "", (error: Error) => error.message);
  expect(message).toContain("스레드 채널 id: 없음");
  expect(message).not.toContain("channel-send");
  expect(calls().some((path) => path.endsWith("/file"))).toBe(false);
  expect(stdout).not.toHaveBeenCalled();
});

test("파일을 주지 않으면 편집기를 열고 공개 API로 스레드를 만들며 JSON은 배열이 아니다", async () => {
  const result = { id: "log-1", channelId: threadId };
  reply.mockResolvedValueOnce(Response.json({ header: { isSuccessful: true }, result }));
  await run(threadTarget, "--json");
  expect(openInEditor).toHaveBeenCalledExactlyOnceWith("");
  expect(calls()[0]).toContain("threads/create-and-send");
  expect(reply.mock.calls[0]![0].headers.has("Authorization")).toBe(true);
  expect(Array.isArray(JSON.parse(String(stdout.mock.lastCall?.[0])))).toBe(false);
});

test("thread-send 도움말에 파일 전송과 세션 저장 안내가 있다", async () => {
  vi.resetModules();
  const { messengerThreadSendCommand } = await import("./thread-send.js");
  messengerThreadSendCommand.outputHelp();
  const help = stdout.mock.calls.map(([text]) => String(text)).join("");
  expect(help).toContain("--file");
  expect(help).toContain("session-cookie");
  expect(help).toContain("공식 API 문서에 없는 경로");
});

test("참조 문서에 스레드 파일 순서와 실패 시 재전송 안내가 있다", async () => {
  const doc = await readFile(new URL("../../../skills/dooray-cli/references/messenger.md", import.meta.url), "utf8");
  expect(doc).toContain("대화방 글, 스레드 첫 글, 스레드 파일");
  expect(doc).toContain("channel-send --channel");
  expect(doc).toContain("스레드 채널 id: 없음");
  expect(doc).toContain("종료 코드 3");
});

test("파일 없이 본문을 생략하면 기존처럼 편집기를 열고 API 키로 보내며 JSON 객체를 출력한다", async () => {
  const result = { id: "log-1", channelId };
  reply.mockResolvedValueOnce(Response.json({ header: { isSuccessful: true }, result }));
  await run(target, "--json");
  expect(openInEditor).toHaveBeenCalledExactlyOnceWith("");
  expect(getConfig).not.toHaveBeenCalled();
  expect(reply.mock.calls[0]![0].headers.has("Authorization")).toBe(true);
  expect(calls()).toEqual([`/messenger/v1/channels/${channelId}/logs`]);
  expect(JSON.parse(String(stdout.mock.lastCall?.[0]))).toEqual(result);
});
