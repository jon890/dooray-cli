/** 메신저 파일을 확인하고, 저장한 웹 세션으로 글과 파일을 순서대로 보낸다. */
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { basename, extname } from "node:path";
import { Option } from "commander";
import type { MessengerSentMessage } from "@/api/messenger/types.js";
import { WebSessionExpiredError } from "@/api/web/http.js";
import { createWebClient } from "@/api/web/index.js";
import { readBodyInputOrNull, type BodyInputOptions } from "@/body/body-input.js";
import { configReadErrorMessage, getConfig, warnConfigFileSecurity } from "@/config/store.js";
import { parseSessionCookie, resolveWebBaseUrl } from "@/config/web-auth.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { shellQuote } from "@/utils/command-hint.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_CONFIG_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { uploadBlob } from "@/utils/upload-blob.js";

export const SAVE_SESSION = "파일을 보내려면 브라우저에서 SESSION 쿠키를 꺼내 dooray config set session-cookie - 로 저장하세요.";
export const messengerFileHelp = "파일을 보내려면 저장한 웹 세션이 필요합니다. 공식 API 문서에 없는 경로라 예고 없이 막힐 수 있습니다.";
const NO_THREAD_PARENT = "스레드를 달 대화방 글이 없습니다. --log 또는 --body 나 --body-file 을 지정하세요.";
const EMPTY_MESSAGE = "빈 메시지는 전송할 수 없습니다.";

export function messengerFileOption(): Option {
  return new Option("--file <path>", "보낼 로컬 파일 경로 (여러 번 지정 가능)")
    .argParser((path: string, paths: string[] = []) => [...paths, path]);
}

async function readAttachment(path: string): Promise<{ name: string; blob: Blob }> {
  const name = basename(path);
  try {
    if (path !== "-") {
      // 일반 파일만 읽는다. FIFO를 열 때 쓰는 쪽을 기다리며 멈추지 않는다.
      const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
      try {
        if ((await handle.stat()).isFile()) {
          const bytes = await handle.readFile();
          const ext = extname(name).toLowerCase();
          const blob = ext === ".html" || ext === ".htm"
            ? new Blob([bytes], { type: "text/html" })
            : uploadBlob(bytes, name);
          return { name, blob };
        }
      } finally {
        await handle.close();
      }
    }
  } catch {
    // 경로를 확인할 수 있도록 파일 시스템 오류를 같은 입력 오류로 안내한다.
  }
  throw new DoorayCliError(`--file에 읽을 수 있는 파일 경로를 지정하세요: ${JSON.stringify(path)}`, EXIT_PARAM_ERROR);
}

async function createFileClient() {
  const result = await getConfig({ sessionOnly: true });
  if (result.state === "invalid" || result.state === "unreadable") {
    throw new DoorayCliError(configReadErrorMessage(result), EXIT_CONFIG_ERROR);
  }
  if (result.state === "absent" || !result.config.sessionCookie) {
    throw new DoorayCliError(SAVE_SESSION, EXIT_PARAM_ERROR);
  }
  const { config } = result;
  await warnConfigFileSecurity();
  return createWebClient(parseSessionCookie(result.config.sessionCookie), resolveWebBaseUrl(config), config.baseUrl);
}

export async function sendMessengerFiles(
  options: BodyInputOptions & { file: string[] },
  output: OutputOptions,
  resolveChannel: (client: ReturnType<typeof createWebClient>) => Promise<string>,
): Promise<void> {
  const files = [];
  for (const path of options.file) files.push(await readAttachment(path));
  const body = await readBodyInputOrNull(options);
  const client = await createFileClient();
  const sent: MessengerSentMessage[] = [];
  let sentFileCount = 0;
  let sending = false;

  try {
    const channelId = await resolveChannel(client);
    sending = true;
    if (body?.trim()) {
      const { result } = await client.sendChannelMessage(channelId, body);
      sent.push({ id: result.id, channelId: result.channelId ?? channelId });
    }
    for (const file of files) {
      sent.push(await client.sendMessengerFile(channelId, file.name, file.blob));
      sentFileCount += 1;
    }
  } catch (error) {
    const failure = error instanceof WebSessionExpiredError
      ? new DoorayCliError(SAVE_SESSION, EXIT_PARAM_ERROR, { cause: error })
      : error;
    if (!sending || !(failure instanceof DoorayCliError)) throw failure;

    const completed = sent.map(({ id }) => sanitizeForTerminal(id)).join(", ");
    const pending = files.slice(sentFileCount).map(({ name }) => JSON.stringify(name)).join(", ");
    throw new DoorayCliError(
      `보낸 메시지 log-id: ${completed || "없음"}\n보내지 못한 파일: ${pending}\n${failure.message}`,
      failure.exitCode,
      { cause: failure, retryAfterMs: failure.retryAfterMs },
    );
  }

  if (output.json) printJson(sent);
  else if (output.quiet) printQuiet(sent.map(({ id }) => id));
  else {
    for (const { id } of sent) process.stdout.write(`메시지를 전송했습니다 (log-id: ${sanitizeForTerminal(id)})\n`);
  }
}

export async function sendThreadFiles(
  options: BodyInputOptions & { file: string[]; log?: string; threadBody?: string; threadBodyFile?: string },
  output: OutputOptions,
  resolveChannel: (client: ReturnType<typeof createWebClient>) => Promise<string>,
): Promise<void> {
  const files = [];
  for (const path of options.file) files.push({ path, ...(await readAttachment(path)) });

  let parentText: string | undefined;
  if (!options.log) {
    const channelBody = await readBodyInputOrNull(options);
    if (channelBody == null) throw new DoorayCliError(NO_THREAD_PARENT, EXIT_PARAM_ERROR);
    if (!channelBody.trim()) throw new DoorayCliError(EMPTY_MESSAGE, EXIT_PARAM_ERROR);
    parentText = channelBody;
  }
  const threadRaw = await readBodyInputOrNull(options.log
    ? options
    : { body: options.threadBody, bodyFile: options.threadBodyFile });
  const threadText = threadRaw?.trim() ? threadRaw : undefined;

  const client = await createFileClient();
  const sent: MessengerSentMessage[] = [];
  let sentFileCount = 0;
  let sending = false;
  let threadChannelId: string | undefined;

  try {
    const channelId = await resolveChannel(client);
    let parentLogId: string;
    if (options.log) {
      parentLogId = options.log;
    } else {
      const text = parentText;
      if (text === undefined) throw new DoorayCliError(NO_THREAD_PARENT, EXIT_PARAM_ERROR);
      sending = true;
      const { result } = await client.sendChannelMessage(channelId, text);
      parentLogId = result.id;
      sent.push({ id: result.id, channelId: result.channelId ?? channelId });
    }
    sending = true;
    threadChannelId = await client.openMessengerThread(channelId, parentLogId);
    if (threadText) {
      const { result } = await client.sendChannelMessage(threadChannelId, threadText);
      sent.push({ id: result.id, channelId: result.channelId ?? threadChannelId });
    }
    for (const file of files) {
      sent.push(await client.sendMessengerFile(threadChannelId, file.name, file.blob));
      sentFileCount += 1;
    }
  } catch (error) {
    const failure = error instanceof WebSessionExpiredError
      ? new DoorayCliError(SAVE_SESSION, EXIT_PARAM_ERROR, { cause: error })
      : error;
    if (!sending || !(failure instanceof DoorayCliError)) throw failure;

    const completed = sent.map(({ id }) => sanitizeForTerminal(id)).join(", ");
    const pendingFiles = files.slice(sentFileCount);
    const pending = pendingFiles.map(({ name }) => JSON.stringify(name)).join(", ");
    const lines = [
      `보낸 메시지 log-id: ${completed || "없음"}`,
      `보내지 못한 파일: ${pending}`,
      `스레드 채널 id: ${threadChannelId ? sanitizeForTerminal(threadChannelId) : "없음"}`,
    ];
    if (threadChannelId) {
      const channel = sanitizeForTerminal(threadChannelId).replaceAll("'", "'\\''");
      const flags = pendingFiles.map(({ path }) => `--file ${shellQuote(path)}`).join(" ");
      lines.push(`남은 파일: dooray messenger channel-send --channel '${channel}'${flags ? ` ${flags}` : ""}`);
    }
    lines.push(failure.message);
    throw new DoorayCliError(lines.join("\n"), failure.exitCode, { cause: failure, retryAfterMs: failure.retryAfterMs });
  }

  if (threadChannelId === undefined) throw new DoorayCliError(NO_THREAD_PARENT, EXIT_PARAM_ERROR);
  if (output.json) printJson(sent);
  else if (output.quiet) process.stdout.write(`${sanitizeForTerminal(threadChannelId)}\n`);
  else {
    for (const { id } of sent) process.stdout.write(`메시지를 전송했습니다 (log-id: ${sanitizeForTerminal(id)})\n`);
  }
}
