/**
 * `dooray stream mail-index` — 시작 시각 이후 도착한 메일마다 웹 메일 ID, 도착 시각, 제목, 메일함을 낸다. 웹 방식 전용이다.
 *
 * 페이지를 넘기는 규칙과 도착 시각 모양은 `mail-feed.ts` 가 맡는다. 끝까지 읽지 못하면 stdout 에 아무것도 내지 않는다.
 * 동작 결정은 docs/features/stream-mail-index/spec.md, 구조는 같은 폴더의 design.md 를 본다.
 */

import { Command } from "commander";
import { getConfigOrThrow } from "@/config/store.js";
import { createClient } from "@/api/dooray-client.js";
import type { OutputOptions } from "@/formatters/table.js";
import { output, printJson, truncate } from "@/formatters/table.js";
import { formatSentAt } from "@/formatters/datetime.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { startSpinner, stopSpinner } from "@/utils/spinner.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { resolveSinceMs } from "./list.js";
import { fetchMailIndex, type MailIndexItem } from "./mail-feed.js";

/** 서버가 요청 시각 기준 최근 2주만 준다. 이보다 앞선 시작 시각은 끝까지 읽어도 빠진 메일을 알 수 없다. */
export const MAX_SINCE_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** `--since` 를 풀고 14×24시간보다 앞서면 거절한다. 미래 시각은 받는다. */
export function resolveMailIndexSinceMs(value: string, now: number = Date.now()): number {
  const sinceMs = resolveSinceMs(value, now);
  if (sinceMs < now - MAX_SINCE_AGE_MS) {
    throw new DoorayCliError(
      `--since 는 지금에서 14일 안이어야 합니다: "${value}" (서버가 최근 2주의 활동만 줍니다)`,
      EXIT_PARAM_ERROR,
    );
  }
  return sinceMs;
}

export const streamMailIndexCommand = new Command("mail-index")
  .description("웹 방식만. 시작 시각 이후 도착한 메일의 웹 메일 ID, 도착 시각, 제목, 메일함. 끝까지 읽지 못하면 실패한다")
  .requiredOption("--since <date>", "이 시각 이후 도착한 메일만 (YYYY-MM-DD, offset 붙은 ISO8601, prev-<N>d). 지금에서 14일 안")
  .action(async (opts: { since: string }) => {
    const globalOpts = streamMailIndexCommand.optsWithGlobals() as OutputOptions;

    // 검증은 설정 조회·API 호출 전에 둔다.
    const sinceMs = resolveMailIndexSinceMs(opts.since);

    const config = await getConfigOrThrow();
    if (config.authMode !== "web") {
      throw new DoorayCliError(
        "stream mail-index 는 웹 방식에서만 동작합니다. 공개 API 의 메일 항목에는 도착 시각이 없습니다. " +
          "dooray config set auth-mode web 으로 바꾸세요.",
        EXIT_PARAM_ERROR,
      );
    }
    const client = createClient(config);

    startSpinner("메일 목록 조회 중...");
    let items: MailIndexItem[];
    try {
      items = await fetchMailIndex(client, sinceMs);
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
    stopSpinner(true, items.length > 0 ? "조회 완료" : "메일 없음");
    writeItems(globalOpts, items);
  });

function writeItems(globalOpts: OutputOptions, items: MailIndexItem[]): void {
  if (globalOpts.json) {
    printJson(items);
    return;
  }
  const ids = items.map((item) => item.id);
  if (globalOpts.quiet) {
    if (ids.length > 0) output(globalOpts, { headers: [], rows: [], raw: items, ids });
    return;
  }
  if (items.length === 0) {
    process.stdout.write("조건에 맞는 메일이 없습니다.\n");
    return;
  }
  // 서버가 준 문자열은 외부 통제 값이라 출력 직전 control char 를 없앤다.
  const rows = items.map((item) => [
    sanitizeForTerminal(formatSentAt(item.createdAt)),
    item.id,
    sanitizeForTerminal(truncate(item.subject.replace(/\s+/g, " ").trim(), 60)),
  ]);
  output(globalOpts, { headers: ["시각", "메일 ID", "제목"], rows, raw: items, ids });
}
