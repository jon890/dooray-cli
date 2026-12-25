/**
 * `dooray mail reply` — 메일 답장.
 *
 * 발송은 되돌릴 수 없으므로 세 입력 형식(UID, 메일 웹 주소, mail id) 모두 발송 전에 확인을 거친다.
 * 삭제 명령의 확인 규약과 같은 모양이다.
 * - TTY: 원본의 제목, 보낸사람, IMAP 도착 시각, UID 를 보여 주고 기본값이 아니오인 확인을 묻는다.
 *   거절하면 발송 없이 정상 취소한다.
 * - `-y`, `--yes` 가 확인을 생략한다. 생략하는 쪽이 원본이 맞는지 확인할 책임을 진다.
 * - non-TTY 에서 그 옵션이 없으면 설정 조회와 IMAP 접근 전에 `EXIT_PARAM_ERROR`(3)로 중단한다.
 *
 * UID 직접 입력도 예외가 아니다. 원본을 추정하는 것은 mail id 와 웹 주소뿐이지만, 추정 여부가 위험의 전부가 아니다.
 * UID 는 자동화와 에이전트가 `mail list` 결과에서 골라 넘기는 값이라, 잘못 집으면 의도하지 않은 상대에게 답장이 나간다.
 * 실제로 에이전트가 non-TTY 가드를 확인하려고 UID 경로를 실행해 답장이 발송됐다(회신 불가 주소라 수신 서버가 거부했을 뿐이다).
 *
 * 하지 않는 것:
 * - UID 경로는 non-TTY 만 막기: 어느 형식이 확인을 거치는지 외워야 하고, 오인하면 그대로 나간다.
 * - 발송 전 확인 대신 발송 뒤 취소: SMTP 에 그런 수단이 없다. 보낸메일함에 저장해도 발송은 되돌릴 수 없다.
 * - `mail send` 에도 확인 두기: `send` 는 받는 사람을 호출하는 쪽이 직접 적는다. 답장은 서버에서 찾은 값이 받는 사람이 된다.
 *
 * UID 경로도 확인 화면을 만들려고 원본을 먼저 받는다. 그 `getMail` 은 답장 제목과 `In-Reply-To` 때문에 원래 필요해
 * 왕복이 늘지 않는다.
 */
import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { getMail } from "@/api/mail/imap.js";
import { sendMail } from "@/api/mail/smtp.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import type { OutputOptions } from "../../formatters/table.js";
import { printJson } from "../../formatters/table.js";
import { resolveMailTarget, resolveMailUid } from "../../resolvers/mail-input.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { readBodyInput } from "@/body/body-input.js";
import { formatSize } from "../../utils/format-size.js";
import { resolveMailAttachments } from "./attach.js";
import { saveSentCopy } from "./save-sent.js";

function sanitizeReplyPreview(value: string): string {
  return sanitizeForTerminal(value).replace(/[\x80-\x9F\u2028\u2029]/g, "?");
}

export const mailReplyCommand = new Command("reply")
  .description("메일 답장")
  .argument("<target>", "메일 UID / 메일 웹 주소 / 웹 주소의 mail id")
  .option("--body <text>", "답장 본문 (- 입력 시 stdin)")
  .option("--body-file <path>", "답장 본문 파일 경로 (- 입력 시 stdin)")
  .option("--cc <addresses...>", "참조")
  .option("--html", "본문을 HTML로 전송")
  .option("--attach <paths...>", "첨부 파일 경로 (복수 가능)")
  .option("--no-save-sent", "보낸메일함에 저장하지 않음")
  .option("-y, --yes", "원본 메일 확인 생략 (자동화용)")
  .action(async (target, opts) => {
    const globalOpts = mailReplyCommand.optsWithGlobals() as OutputOptions;
    const mailTarget = resolveMailTarget(target);
    const needsConfirmation = !opts.yes;
    if (needsConfirmation && !process.stdin.isTTY) {
      throw new DoorayCliError(
        "non-TTY 환경에서는 원본 메일을 확인할 수 없습니다. " +
          "발송은 되돌릴 수 없으므로 --yes(-y) 플래그로 다시 실행하세요.",
        EXIT_PARAM_ERROR,
      );
    }
    const config = await getConfigOrThrow();

    const body = await readBodyInput(opts);
    if (!body) {
      throw new DoorayCliError("--body 또는 --body-file을 지정하세요", EXIT_PARAM_ERROR);
    }

    const attachments = await resolveMailAttachments(opts.attach);
    const attachmentLines = attachments.map(
      (a) => `  첨부: ${sanitizeReplyPreview(a.filename)} (${formatSize(a.size)})`,
    );

    const spinner = startSpinner(
      mailTarget.kind === "mailId" ? "메일 찾는 중..." : "원본 메일 조회 중...",
    );
    let original: Awaited<ReturnType<typeof getMail>>;
    let messageId: string | null;
    try {
      const { uid, mailbox } = await resolveMailUid(config, target);
      if (mailTarget.kind === "mailId") {
        spinner.text = "원본 메일 조회 중...";
      }
      // getMail 이 이미 envelope 를 받으므로 messageId 를 거기서 쓴다.
      // 따로 조회하면 같은 envelope 를 위해 IMAP 연결을 하나 더 연다.
      original = await getMail(config, uid, mailbox);
      messageId = original.messageId;
    } catch (error) {
      stopSpinner(false);
      throw error;
    }

    // Extract sender email for reply-to
    const fromMatch = original.from.match(/<(.+?)>/);
    const replyTo = fromMatch ? fromMatch[1] : original.from;

    // 확인을 물어볼 자리에서 "조회 완료" 를 내면 이미 답장까지 끝난 것으로 읽힌다.
    stopSpinner(true, needsConfirmation ? "원본 메일 확인 필요" : "원본 메일 조회 완료");

    if (needsConfirmation) {
      const { confirm } = await import("@inquirer/prompts");
      const confirmed = await confirm({
        message: [
          mailTarget.kind === "mailId"
            ? "도착 시각으로 찾은 원본 메일입니다."
            : "이 메일에 답장합니다. 발송은 되돌릴 수 없습니다.",
          `  제목: ${sanitizeReplyPreview(original.subject)}`,
          `  보낸사람: ${sanitizeReplyPreview(original.from)}`,
          `  IMAP 도착 시각: ${original.internalDate?.toISOString() ?? "알 수 없음"}`,
          `  UID: ${original.uid}`,
          ...attachmentLines,
          "이 메일에 답장할까요?",
        ].join("\n"),
        default: false,
      }, { output: process.stderr });
      if (!confirmed) {
        process.stderr.write("취소되었습니다.\n");
        return;
      }
    }

    if (!needsConfirmation && attachmentLines.length) {
      process.stderr.write(`${attachmentLines.join("\n")}\n`);
    }

    startSpinner("답장 발송 중...");
    let result: Omit<Awaited<ReturnType<typeof sendMail>>, "raw">;
    let raw: Buffer;
    try {
      ({ raw, ...result } = await sendMail(config, {
        to: [replyTo],
        cc: opts.cc,
        subject: original.subject.startsWith("Re: ")
          ? original.subject
          : `Re: ${original.subject}`,
        body,
        html: opts.html,
        attachments,
        inReplyTo: messageId ?? undefined,
        references: messageId ?? undefined,
      }));
      stopSpinner(true, "답장 발송 완료");
    } catch (error) {
      stopSpinner(false);
      throw error;
    }

    const saved = await saveSentCopy(config, raw, opts.saveSent);

    if (globalOpts.json) {
      printJson({ ...result, attachments: attachments.map((a) => a.filename), ...saved });
    } else {
      process.stdout.write(
        `답장 발송 완료\n` +
          `  To: ${replyTo}\n` +
          `  Message-ID: ${result.messageId}\n` +
          (attachments.length
            ? `  첨부: ${attachments.map((a) => sanitizeReplyPreview(a.filename)).join(", ")}\n`
            : ""),
      );
    }
  });
