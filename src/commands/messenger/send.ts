import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import { resolveMemberByIdOrEmail } from "../../resolvers/member.js";
import { openInEditor } from "../../editor/index.js";
import { readBodyInputOrNull } from "@/body/body-input.js";
import type { OutputOptions } from "../../formatters/table.js";
import { printJson, printQuiet } from "../../formatters/table.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import { messengerFileHelp, messengerFileOption, sendMessengerFiles } from "@/commands/messenger/send-files.js";

async function requireRecipient(client: Parameters<typeof resolveMemberByIdOrEmail>[0], to: string): Promise<string> {
  const memberId = await resolveMemberByIdOrEmail(client, to);
  if (memberId == null) {
    throw new DoorayCliError(
      `--to 는 organizationMemberId 또는 이메일만 지원합니다 (이름 미지원): "${to}"`,
      EXIT_PARAM_ERROR,
    );
  }
  return memberId;
}

export const messengerSendCommand = new Command("send")
  .description("메신저 1:1 대화방에 글이나 파일 전송 (본문과 파일을 모두 생략하면 $EDITOR)")
  .option("--to <id|email>", "받는 사람 (organizationMemberId 또는 이메일 — 이름 미지원)")
  .option("--body <text>", "메시지 본문 (- 입력 시 stdin에서 읽기)")
  .option("--body-file <path>", "본문 파일 경로 (- 입력 시 stdin에서 읽기)")
  .addOption(messengerFileOption())
  .addHelpText("after", `\n${messengerFileHelp}\n\n예시\n  dooray messenger send --to user@example.com --file ./report.html\n`)
  .action(async (opts) => {
    if (!opts.to) {
      throw new DoorayCliError("--to 옵션은 필수입니다.", EXIT_PARAM_ERROR);
    }

    const globalOpts = messengerSendCommand.optsWithGlobals() as OutputOptions;
    if (opts.file?.length) {
      await sendMessengerFiles(opts, globalOpts, async (client) => {
        const memberId = await requireRecipient(client, opts.to);
        const channelId = await client.findDirectMessengerChannel(memberId);
        if (!channelId) {
          throw new DoorayCliError(
            "파일은 웹 세션으로 보내므로 기존 대화방이 필요합니다. 먼저 메신저에서 상대와 1:1 대화 또는 나와의 대화를 시작하세요.",
            EXIT_PARAM_ERROR,
          );
        }
        return channelId;
      });
      return;
    }
    const config = await getConfigOrThrow();
    const client = createClient(config);

    const memberId = await requireRecipient(client, opts.to);

    let bodyContent = await readBodyInputOrNull(opts);
    if (bodyContent == null) {
      bodyContent = await openInEditor("");
    }
    if (!bodyContent.trim()) {
      throw new DoorayCliError("빈 메시지는 전송할 수 없습니다.", EXIT_PARAM_ERROR);
    }

    startSpinner("메시지 전송 중...");
    try {
      const res = await client.sendDirectMessage(memberId, bodyContent);
      stopSpinner(true, `메시지를 전송했습니다 (log-id: ${res.result.id})`);
      if (globalOpts.json) {
        printJson(res.result);
      } else if (globalOpts.quiet) {
        printQuiet([res.result.id]);
      } else {
        process.stdout.write(`메시지를 전송했습니다 (log-id: ${res.result.id})\n`);
      }
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
  });
