import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import { resolveMessengerChannel } from "../../resolvers/messenger-channel.js";
import { buildOrganizationMemberNameMap } from "../../resolvers/member.js";
import type { MessengerLog } from "@/api/messenger/types.js";
import type { OutputOptions } from "../../formatters/table.js";
import { output, printJson, truncate } from "../../formatters/table.js";
import { formatSentAt } from "../../formatters/datetime.js";
import { formatSize } from "../../utils/format-size.js";
import { sanitizeForTerminal } from "../../utils/sanitize.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";

// 서버가 받아주는 size 상한. 넘겨도 1000 건만 오므로 조용히 자르지 않고 거부한다.
export const MAX_LOG_COUNT = 1000;
const DEFAULT_LOG_COUNT = 20;
const TEXT_MAX_LEN = 60;
const FILE_NAME_MAX_LEN = 30;

function senderId(log: MessengerLog): string | undefined {
  // sender.type 이 member 가 아닌 경우(봇 등)엔 organizationMemberId 가 없을 수 있다.
  return log.sender?.member?.organizationMemberId;
}

// 파일 메시지는 text 가 파일명과 같아 그대로 두면 무엇이 파일인지 표에서 구분되지 않는다.
// text 가 파일명과 다르면(REPLY 에 파일이 붙은 경우 등) 그 본문을 뒤에 잇는다.
// 이름을 먼저 잘라 둬야 칸 전체를 자를 때 크기와 본문이 남는다.
function contentOf(log: MessengerLog): string {
  const text = log.text ?? "";
  if (!log.file) return text;
  const name = log.file.fileName ?? log.file.title ?? text;
  const head = `[파일] ${truncate(name, FILE_NAME_MAX_LEN)} (${formatSize(log.file.fileSize)})`;
  // macOS 에서 올린 파일은 NFD 로 올 수 있어 정규화한 뒤 비교한다.
  const sameAsName = text.trim().normalize("NFC") === name.trim().normalize("NFC");
  return text.trim() !== "" && !sameAsName ? `${head} ${text}` : head;
}

// 다음 명령(file download, logs)에 그대로 넣을 id 라 자르지 않는다 (ADR-072).
// 줄바꿈은 항목 구분자라 sanitize 를 항목마다 하고 나서 잇는다.
function referenceOf(log: MessengerLog): string {
  const refs: string[] = [];
  if (log.file) refs.push(`파일 ${log.file.id}`);
  if (log.thread) refs.push(`스레드(${log.thread.totalCount ?? "?"}) ${log.thread.channelId}`);
  return refs.map(sanitizeForTerminal).join("\n");
}

// 데이터가 아니라 안내이므로 stderr. logs 는 서버 순서(최신이 앞)라 마지막이 가장 오래된 메시지다.
// 웹 방식은 --before 를 거절하므로(web-support/messenger.ts) 그때는 더 있다는 사실만 알린다.
function warnHasMore(hasMore: boolean | undefined, logs: MessengerLog[], canUseBefore: boolean): void {
  if (hasMore !== true) return;
  const oldest = logs.at(-1);
  const next = oldest && canUseBefore ? ` 이어서 보려면 --before ${sanitizeForTerminal(oldest.id)} 를 붙이세요.` : "";
  process.stderr.write(
    `⚠  이보다 오래된 메시지가 더 있지만 가져오지 않았습니다.${next}\n`,
  );
}

// 스레드 답글을 읽는 별도 명령은 없고 같은 logs 에 스레드 channelId 를 넣는다 (ADR-072).
// 참조 열의 id 만으로는 그 방법이 드러나지 않아 표에 스레드가 있으면 다음 명령을 알린다.
// 데이터가 아니라 안내이므로 stderr 이고, 표 모드에서만 낸다.
function hintThreadReplies(logs: MessengerLog[]): void {
  const first = logs.find((l) => l.thread?.channelId);
  if (!first?.thread) return;
  process.stderr.write(
    `ℹ  스레드 답글은 참조 열의 스레드 channelId 를 logs 에 넣어 읽습니다: ` +
      `dooray messenger logs ${sanitizeForTerminal(first.thread.channelId)}\n`,
  );
}

export const messengerLogsCommand = new Command("logs")
  .description(
    "메신저 대화방·스레드 메시지 조회 (최근 N건, 한 번에 최대 1000건). 그 이전은 --before 로 이어 받는다. " +
      "스레드 답글은 참조 열의 스레드 channelId 를 <channel> 로 넣어 읽고, 파일 id 는 file download 로 받는다. " +
      "공식 API 문서에 없는 endpoint 라 예고 없이 막힐 수 있다",
  )
  .argument("<channel>", "대화방 channelId 또는 이름 (부분일치). 스레드 답글은 스레드 channelId")
  .option("-n, --count <n>", `가져올 개수 (기본 ${DEFAULT_LOG_COUNT})`, String(DEFAULT_LOG_COUNT))
  .option("--before <messageId>", "이 메시지보다 오래된 것만 조회 (그 메시지는 빠진다). 대화방에 없는 ID 면 빈 결과가 온다")
  .action(async (channel: string, opts: { count: string; before?: string }) => {
    const globalOpts = messengerLogsCommand.optsWithGlobals() as OutputOptions;

    // 검증은 spinner 시작 전 (comment latest 와 동일 순서)
    const n = Number(opts.count);
    if (!Number.isInteger(n) || n <= 0) {
      throw new DoorayCliError("--count는 양의 정수여야 합니다.", EXIT_PARAM_ERROR);
    }
    if (n > MAX_LOG_COUNT) {
      throw new DoorayCliError(
        // 설정을 읽기 전이라 인증 방식을 모른다. 웹 방식은 --before 를 거절하므로 문구에 방식을 밝힌다.
        `--count는 최대 ${MAX_LOG_COUNT}까지 지원합니다. API 키 방식에서는 그 이전 메시지를 --before 로 이어서 조회할 수 있습니다.`,
        EXIT_PARAM_ERROR,
      );
    }
    // 서버는 숫자가 아닌 ID 에 500 을 준다.
    if (opts.before !== undefined && !/^\d{15,}$/.test(opts.before)) {
      throw new DoorayCliError("--before 에는 messenger logs 에 나온 숫자 메시지 ID를 입력하세요.", EXIT_PARAM_ERROR);
    }

    const config = await getConfigOrThrow();
    const client = createClient(config);
    const canUseBefore = config.authMode !== "web";

    const channelId = await resolveMessengerChannel(client, channel);

    startSpinner("메시지 조회 중...");
    let logs: MessengerLog[];
    let hasMore: boolean | undefined;
    try {
      const res = await client.getChannelLogs(channelId, n, opts.before);
      logs = res.result ?? [];
      hasMore = res.hasMore;
    } catch (e) {
      stopSpinner(false);
      throw e;
    }

    if (globalOpts.json) {
      // 서버 응답 result 원형 (ADR-031 의 raw 출력과 같은 취지) — 이름을 끼워넣지 않는다.
      stopSpinner(true, "조회 완료");
      printJson(logs);
      warnHasMore(hasMore, logs, canUseBefore);
      return;
    }

    // API 는 최신이 앞(seq 내림차순). 대화는 위에서 아래로 읽으므로 뒤집는다.
    const ordered = [...logs].reverse();

    if (globalOpts.quiet) {
      stopSpinner(true, ordered.length > 0 ? "조회 완료" : "메시지 없음");
      // 빈 배열에 printQuiet 를 부르면 빈 줄 하나가 나간다. 아무것도 내지 않는다.
      if (ordered.length > 0) {
        output(globalOpts, { headers: [], rows: [], raw: ordered, ids: ordered.map((l) => l.id) });
      }
      warnHasMore(hasMore, logs, canUseBefore);
      return;
    }

    if (ordered.length === 0) {
      stopSpinner(true, "메시지 없음");
      process.stdout.write("메시지가 없습니다.\n");
      warnHasMore(hasMore, logs, canUseBefore);
      return;
    }

    // 이름 해석까지 끝난 뒤에 완료를 찍는다 — 조회 직후에 찍으면 뒤따르는
    // 멤버 조회 동안 멈춘 것처럼 보인다.
    const nameMap = await buildOrganizationMemberNameMap(
      client,
      ordered.map(senderId).filter((id): id is string => !!id),
    );
    stopSpinner(true, "조회 완료");

    const rows = ordered.map((log) => {
      const id = senderId(log);
      const sender = (id && nameMap.get(id)) || id || log.sender?.type || "";
      // 서버가 준 문자열은 외부 통제 값이라 출력 직전 control char 를 없앤다.
      return [
        formatSentAt(log.sentAt),
        sanitizeForTerminal(sender),
        sanitizeForTerminal(truncate(contentOf(log), TEXT_MAX_LEN)),
        referenceOf(log),
      ];
    });

    output(globalOpts, {
      headers: ["시각", "보낸이", "내용", "참조"],
      rows,
      raw: ordered,
      ids: ordered.map((l) => l.id),
    });
    warnHasMore(hasMore, logs, canUseBefore);
    hintThreadReplies(ordered);
  });
