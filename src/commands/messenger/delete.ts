/** `dooray messenger delete` — 대화방이나 스레드의 메시지 한 건을 영구 삭제한다. */
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { getConfigOrThrow } from "@/config/store.js";
import { emitDeleteResult } from "@/formatters/file-output.js";
import type { OutputOptions } from "@/formatters/table.js";
import { resolveMessengerChannel } from "@/resolvers/messenger-channel.js";
import { authorizeDeletion, promptDeletion } from "@/utils/delete-confirmation.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { startSpinner, stopSpinner } from "@/utils/spinner.js";

export const messengerDeleteCommand = new Command("delete")
  .description("메신저 메시지 영구 삭제")
  .argument("<channel>", "대화방 channelId 또는 이름 (부분일치). 스레드 답글은 스레드 channelId")
  .argument("<messageId>", "messenger logs 에 나온 메시지 ID")
  .option("-y, --yes", "확인 없이 삭제 (자동화용)")
  .action(async (channel: string, messageId: string, opts: { yes?: boolean }) => {
    const confirmed = await authorizeDeletion(
      !!opts.yes,
      !!process.stdin.isTTY,
      () => promptDeletion("메신저 메시지를 영구 삭제할까요?"),
    );
    if (!confirmed) {
      process.stderr.write("취소되었습니다.\n");
      return;
    }
    if (!/^\d{15,}$/.test(messageId)) {
      throw new DoorayCliError("messenger logs 에 나온 숫자 메시지 ID를 입력하세요.", EXIT_PARAM_ERROR);
    }

    const globalOpts = messengerDeleteCommand.optsWithGlobals() as OutputOptions;
    const config = await getConfigOrThrow();
    const client = createClient(config);
    const channelId = await resolveMessengerChannel(client, channel);

    startSpinner("메시지 삭제 중...");
    try {
      await client.deleteChannelLog(channelId, messageId);
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
    stopSpinner(true, "메시지 삭제 완료");

    emitDeleteResult(globalOpts, {
      id: messageId,
      jsonKey: "messageId",
      message: `메시지가 삭제되었습니다: ${messageId}`,
    });
  });
