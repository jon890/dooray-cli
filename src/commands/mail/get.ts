/**
 * `dooray mail get` — 메일 상세 조회.
 *
 * 첨부 목록은 평문에서는 첨부가 있을 때만, `--json` 에서는 `attachments` 배열로 항상 낸다(없으면 빈 배열).
 * `--with-attachments` 같은 옵션 뒤에 두지 않는다. 이미 받은 원문에서 나와 추가 호출이 없고,
 * 옵션 뒤에 두면 에이전트가 옵션을 알아야 첨부가 있는지 알 수 있다.
 */
import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { getMail } from "@/api/mail/imap.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import type { OutputOptions } from "../../formatters/table.js";
import { printJson } from "../../formatters/table.js";
import { resolveMailTarget, resolveMailUid } from "../../resolvers/mail-input.js";
import chalk from "chalk";
import { formatSize } from "../../utils/format-size.js";
import { sanitizeForTerminal } from "../../utils/sanitize.js";

export const mailGetCommand = new Command("get")
  .description("메일 상세 조회")
  .argument("<target>", "메일 UID / 메일 웹 주소 / 웹 주소의 mail id")
  .action(async (target) => {
    const globalOpts = mailGetCommand.optsWithGlobals() as OutputOptions;
    const mailTarget = resolveMailTarget(target);
    const config = await getConfigOrThrow();

    const spinner = startSpinner(
      mailTarget.kind === "mailId" ? "메일 찾는 중..." : "메일 조회 중...",
    );
    try {
      const { uid, mailbox } = await resolveMailUid(config, target);
      if (mailTarget.kind === "mailId") {
        spinner.text = "메일 조회 중...";
      }
      const mail = await getMail(config, uid, mailbox);
      stopSpinner(true, "메일 조회 완료");

      if (globalOpts.json) {
        printJson({
          uid: mail.uid,
          subject: mail.subject,
          from: mail.from,
          to: mail.to,
          date: mail.date?.toISOString() ?? null,
          isRead: mail.isRead,
          body: mail.body,
          attachments: mail.attachments,
        });
      } else {
        const attachmentLines =
          mail.attachments.length > 0
            ? `${chalk.bold("첨부:")} ${mail.attachments.length}개\n` +
              mail.attachments
                .map(
                  (a) =>
                    `  ${a.index}. ${sanitizeForTerminal(a.fileName)} (${formatSize(a.size)})${a.inline ? " [인라인]" : ""}\n`,
                )
                .join("")
            : "";
        process.stdout.write(
          `${chalk.bold("제목:")} ${mail.subject}\n` +
            `${chalk.bold("보낸사람:")} ${mail.from}\n` +
            `${chalk.bold("받는사람:")} ${mail.to.join(", ")}\n` +
            `${chalk.bold("날짜:")} ${mail.date?.toLocaleString("ko-KR") ?? ""}\n` +
            `${chalk.bold("읽음:")} ${mail.isRead ? "예" : "아니오"}\n` +
            attachmentLines +
            `\n${mail.body}\n`,
        );
      }
    } catch (error) {
      stopSpinner(false);
      throw error;
    }
  });
