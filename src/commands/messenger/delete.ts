/** `dooray messenger delete` — 대화방이나 스레드의 메시지 한 건을 영구 삭제한다. */
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { getConfigOrThrow } from "@/config/store.js";
import { emitDeleteResult } from "@/formatters/file-output.js";
import type { OutputOptions } from "@/formatters/table.js";
import { resolveMessengerChannelTarget } from "@/resolvers/messenger-channel.js";
import { authorizeDeletion, promptDeletion } from "@/utils/delete-confirmation.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { startSpinner, stopSpinner } from "@/utils/spinner.js";

type DeleteContext = {
  client: ReturnType<typeof createClient>;
  channel: { id: string; title?: string };
};

export const messengerDeleteCommand = new Command("delete")
  .description("메신저 메시지 영구 삭제")
  .argument("<channel>", "대화방 channelId 또는 이름 (부분일치). 스레드 답글은 스레드 channelId")
  .argument("<messageId>", "messenger logs 에 나온 메시지 ID")
  .option("-y, --yes", "확인 없이 삭제 (자동화용)")
  .action(async (channelInput: string, messageId: string, opts: { yes?: boolean }) => {
    // 설정을 읽지 않는 검사라 확인보다 앞에 둔다. 잘못된 ID 에 삭제 여부를 묻지 않는다.
    if (!/^\d{15,}$/.test(messageId)) {
      throw new DoorayCliError("messenger logs 에 나온 숫자 메시지 ID를 입력하세요.", EXIT_PARAM_ERROR);
    }

    // 확인 문구에 골라진 대화방을 보여 주려고 확인 안에서 대화방을 찾는다 (calendar event delete 와 같은 방식).
    // 설정 로드는 확인 안이나 확인을 통과한 뒤에만 일어나므로 non-TTY 선차단 순서(ADR-036)는 그대로다.
    let ctx: DeleteContext | undefined;
    const load = async (): Promise<DeleteContext> => {
      if (ctx != null) return ctx;
      const config = await getConfigOrThrow();
      const client = createClient(config);
      ctx = { client, channel: await resolveMessengerChannelTarget(client, channelInput) };
      return ctx;
    };

    const confirmed = await authorizeDeletion(!!opts.yes, !!process.stdin.isTTY, async () => {
      const { channel } = await load();
      return promptDeletion(`${describeChannel(channel)}의 메시지 ${messageId} 를 영구 삭제할까요?`);
    });
    if (!confirmed) {
      process.stderr.write("취소되었습니다.\n");
      return;
    }

    const globalOpts = messengerDeleteCommand.optsWithGlobals() as OutputOptions;
    const { client, channel } = await load();

    startSpinner("메시지 삭제 중...");
    try {
      await client.deleteChannelLog(channel.id, messageId);
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
    stopSpinner(true, "메시지 삭제 완료");

    emitDeleteResult(globalOpts, {
      id: messageId,
      jsonKey: "messageId",
      message: `메시지가 삭제되었습니다: ${messageId} (대화방 ${channel.id})`,
    });
  });

// 제목은 서버가 준 외부 값이라 터미널 제어 문자를 없앤다. channelId 를 직접 넣었으면 목록을 조회하지 않아 제목이 없다.
function describeChannel(channel: { id: string; title?: string }): string {
  return channel.title ? `대화방 "${sanitizeForTerminal(channel.title)}"(${channel.id})` : `대화방 ${channel.id}`;
}
