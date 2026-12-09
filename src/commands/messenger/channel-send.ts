import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import { resolveMessengerChannel } from "../../resolvers/messenger-channel.js";
import { openInEditor } from "../../editor/index.js";
import { readBodyInputOrNull } from "@/body/body-input.js";
import type { OutputOptions } from "../../formatters/table.js";
import { printJson, printQuiet } from "../../formatters/table.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import { messengerFileHelp, messengerFileOption, sendMessengerFiles } from "@/commands/messenger/send-files.js";

export const messengerChannelSendCommand = new Command("channel-send")
  .description("메신저 대화방에 글이나 파일 전송 (본문과 파일을 모두 생략하면 $EDITOR)")
  .option("--channel <channelId|이름>", "대화방 channelId 또는 이름 (부분일치)")
  .option("--body <text>", "메시지 본문 (- 입력 시 stdin에서 읽기)")
  .option("--body-file <path>", "본문 파일 경로 (- 입력 시 stdin에서 읽기)")
  .addOption(messengerFileOption())
  .addHelpText("after", `\n${messengerFileHelp}\n\n예시\n  dooray messenger channel-send --channel "배포알림" --file ./report.html\n`)
  .action(async (opts) => {
    if (!opts.channel) {
      throw new DoorayCliError("--channel 옵션은 필수입니다.", EXIT_PARAM_ERROR);
    }

    const globalOpts = messengerChannelSendCommand.optsWithGlobals() as OutputOptions;
    if (opts.file?.length) {
      await sendMessengerFiles(opts, globalOpts, (client) => resolveMessengerChannel(client, opts.channel));
      return;
    }
    const config = await getConfigOrThrow();
    const client = createClient(config);

    const channelId = await resolveMessengerChannel(client, opts.channel);

    let bodyContent = await readBodyInputOrNull(opts);
    if (bodyContent == null) {
      bodyContent = await openInEditor("");
    }
    if (!bodyContent.trim()) {
      throw new DoorayCliError("빈 메시지는 전송할 수 없습니다.", EXIT_PARAM_ERROR);
    }

    startSpinner("메시지 전송 중...");
    try {
      const res = await client.sendChannelMessage(channelId, bodyContent);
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
