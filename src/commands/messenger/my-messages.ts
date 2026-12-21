/**
 * `dooray messenger my-messages` — 최근 대화방에서 내가 보낸 메시지만 모은다.
 *
 * 대화방 목록은 `GET /messenger/v1/channels` 한 번이고, 로그는 방마다
 * `GET /messenger/v1/channels/{id}/logs` 한 번이다. 방마다 최근 N건만 보고 그 이전은 이어 받지 않는다.
 * 로그 경로는 공식 문서에 없다. 봇·웹훅처럼 멤버가 아닌 발신자는 뺀다.
 */

import { Command, Option } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import type { MessengerChannel, MessengerLog } from "@/api/messenger/types.js";
import type { OutputOptions } from "../../formatters/table.js";
import { output, printJson, truncate } from "../../formatters/table.js";
import { formatSentAt } from "../../formatters/datetime.js";
import { sanitizeForTerminal } from "../../utils/sanitize.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import {
  BULK_CONCURRENCY_HELP,
  BULK_DELAY_HELP,
  BulkBudget,
  bulkMaxCallsHelp,
  CallBudgetExceeded,
  DEFAULT_MESSENGER_MAX_CALLS,
  parseBulkLimit,
} from "../../utils/bulk-budget.js";
import { ensureMe } from "../../resolvers/me.js";
import { MAX_LOG_COUNT } from "./logs.js";
import { CHANNEL_TYPES, resolveSince } from "./channels.js";
import {
  countExcludedByDefault,
  filterAndSortChannels,
  formatExcludedNotice,
} from "./channel-list.js";

const DEFAULT_CHANNELS = 5;
const DEFAULT_PER_CHANNEL = 30;
const TEXT_MAX_LEN = 60;

export interface MyMessageRecord {
  id: string;
  channelId: string;
  type: string;
  title?: string;
  sentAt?: string;
  text: string;
  thread?: { channelId: string; totalCount?: string };
}

interface MyMessagesOptions {
  channels: string;
  perChannel: string;
  since?: string;
  type?: (typeof CHANNEL_TYPES)[number];
  all?: boolean;
  delay?: string;
  concurrency?: string;
  maxCalls?: string;
}

function positiveInt(raw: string, flag: string, max: number): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new DoorayCliError(`--${flag} 는 1 이상 ${max} 이하의 정수여야 합니다.`, EXIT_PARAM_ERROR);
  }
  return value;
}

/** 멤버가 아닌 발신자(봇, 웹훅)와 내가 아닌 멤버는 뺀다. type 이 없어도 내 id 면 남긴다. */
export function isMySentMessage(log: MessengerLog, myId: string): boolean {
  const type = log.sender?.type;
  if (type != null && type.toLowerCase() !== "member") return false;
  return log.sender?.member?.organizationMemberId === myId;
}

export function toMyMessageRecord(channel: MessengerChannel, log: MessengerLog): MyMessageRecord {
  const record: MyMessageRecord = {
    id: log.id,
    channelId: channel.id,
    type: channel.type,
    sentAt: log.sentAt,
    text: log.text ?? "",
  };
  if (channel.title) record.title = channel.title;
  if (log.thread?.channelId) {
    record.thread = { channelId: log.thread.channelId };
    if (log.thread.totalCount != null) record.thread.totalCount = log.thread.totalCount;
  }
  return record;
}

function sentAtMs(log: MessengerLog): number {
  const ms = log.sentAt ? Date.parse(log.sentAt) : NaN;
  return Number.isNaN(ms) ? -Infinity : ms;
}

export function selectMyMessages(logs: MessengerLog[], myId: string, sinceMs: number | undefined): MessengerLog[] {
  return logs.filter((log) => {
    if (!isMySentMessage(log, myId)) return false;
    if (sinceMs == null) return true;
    const ms = sentAtMs(log);
    return ms !== -Infinity && ms >= sinceMs;
  });
}

function sortNewestFirst(records: MyMessageRecord[]): MyMessageRecord[] {
  return [...records].sort((left, right) => sentAtMs(right) - sentAtMs(left));
}

export const messengerMyMessagesCommand = new Command("my-messages")
  .description(
    "최근 대화방에서 내가 보낸 메시지만 모은다. " +
      `기본(--channels ${DEFAULT_CHANNELS} --per-channel ${DEFAULT_PER_CHANNEL})은 대화방 목록 1회와 로그 ${DEFAULT_CHANNELS}회, ` +
      "내 정보가 캐시에 없으면 1회를 더해 6~7회다. 로그는 방마다 1회이고 페이지는 없다. " +
      "간격 기본 250ms, 동시 1개라 초당 4회를 넘지 않는다. " +
      "GET .../logs 는 공식 API 문서에 없어 예고 없이 막힐 수 있다",
  )
  .option("--channels <n>", `수정 시각이 최근인 대화방 수. 기본 ${DEFAULT_CHANNELS}`, String(DEFAULT_CHANNELS))
  .option("--per-channel <n>", `대화방마다 가져올 최근 로그 수. 기본 ${DEFAULT_PER_CHANNEL}, 최대 ${MAX_LOG_COUNT}`, String(DEFAULT_PER_CHANNEL))
  .option("--since <date>", "updatedAt 과 sentAt 이 이 시각 이후인 것만 (YYYY-MM-DD 또는 offset 붙은 ISO8601)")
  .addOption(
    new Option("--type <type>", "대화방 종류 (direct, private, me, bot). channels --type 과 같다").choices([
      ...CHANNEL_TYPES,
    ]),
  )
  .option("--all", "보관된 방, 숨긴 방, status 가 normal 이 아닌 방도 포함")
  .option("--delay <ms>", BULK_DELAY_HELP)
  .option("--concurrency <n>", BULK_CONCURRENCY_HELP)
  .option("--max-calls <n>", bulkMaxCallsHelp(DEFAULT_MESSENGER_MAX_CALLS))
  .action(async (opts: MyMessagesOptions) => {
    const globalOpts = messengerMyMessagesCommand.optsWithGlobals() as OutputOptions;
    const channelCount = positiveInt(opts.channels, "channels", 500);
    const perChannel = positiveInt(opts.perChannel, "per-channel", MAX_LOG_COUNT);
    const sinceMs = opts.since != null ? Date.parse(resolveSince(opts.since)) : undefined;
    const limit = parseBulkLimit(
      { delay: opts.delay, concurrency: opts.concurrency, maxCalls: opts.maxCalls },
      { maxCalls: DEFAULT_MESSENGER_MAX_CALLS },
    );

    const config = await getConfigOrThrow();
    const client = createClient(config);
    const budget = new BulkBudget(limit);

    startSpinner("내가 보낸 메시지 조회 중...");
    let records: MyMessageRecord[] = [];
    let capped = false;
    let sinceShortfall = false;
    try {
      const response = await budget.run(() => client.getMessengerChannels());
      const received = response.result ?? [];
      const channels = filterAndSortChannels(received, {
        type: opts.type,
        sinceMs,
        all: opts.all,
      })
        .filter((channel) => channel.id)
        .slice(0, channelCount);
      if (!opts.all) {
        const notice = formatExcludedNotice(
          countExcludedByDefault(received, { type: opts.type, sinceMs }),
          channels.length,
        );
        if (notice) process.stderr.write(notice);
      }
      const me = await ensureMe(client, (run) => budget.run(run));
      const settled = await Promise.allSettled(
        channels.map(async (channel) => {
          const logs = await budget.run(() => client.getChannelLogs(channel.id, perChannel));
          const rows = logs.result ?? [];
          if (sinceMs != null && logs.hasMore === true && rows.length > 0) {
            const oldest = Math.min(...rows.map(sentAtMs));
            if (oldest > sinceMs) sinceShortfall = true;
          }
          return selectMyMessages(rows, me.id, sinceMs).map((log) => toMyMessageRecord(channel, log));
        }),
      );
      for (const outcome of settled) {
        if (outcome.status === "rejected") {
          if (outcome.reason instanceof CallBudgetExceeded) {
            capped = true;
            continue;
          }
          throw outcome.reason;
        }
        records.push(...outcome.value);
      }
      records = sortNewestFirst(records);
    } catch (error) {
      stopSpinner(false);
      throw error;
    }

    stopSpinner(true, capped ? "일부만 조회" : records.length > 0 ? "조회 완료" : "메시지 없음");
    if (sinceShortfall) {
      // 웹 방식은 messenger logs --before 를 거절하므로(web-support/messenger.ts) 그때는 닿지 않는다는 사실만 알린다.
      const next =
        config.authMode === "web" ? "" : " 그 이전 메시지는 messenger logs --before 로 대화방마다 이어 받으세요.";
      process.stderr.write(`ℹ  일부 대화방은 최근 ${perChannel}건이 --since 이전까지 닿지 않습니다.${next}\n`);
    }

    if (globalOpts.json) printJson(records);
    else if (records.length === 0) {
      if (!globalOpts.quiet) process.stdout.write("조건에 맞는 메시지가 없습니다.\n");
    } else {
      output(globalOpts, {
        headers: ["시각", "종류", "대화방", "내용"],
        rows: records.map((record) => [
          formatSentAt(record.sentAt),
          sanitizeForTerminal(record.type),
          sanitizeForTerminal(record.title || record.channelId),
          sanitizeForTerminal(truncate(record.text, TEXT_MAX_LEN)),
        ]),
        raw: records,
        ids: records.map((record) => record.id),
      });
    }
    if (capped) throw new CallBudgetExceeded(limit.maxCalls);
  });
