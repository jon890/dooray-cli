import { Command } from "commander";
import { getConfigOrThrow } from "../../../config/store.js";
import { createClient } from "../../../api/dooray-client.js";
import {
  resolveWikiPageInput,
  WIKI_PAGE_ID_OPTION_DESC,
  WIKI_PAGE_PROJECT_OPTION_DESC,
} from "../../../resolvers/wiki-page-input.js";
import { openInEditor } from "../../../editor/index.js";
import { readBodyInputOrNull } from "@/body/body-input.js";
import { checkAndGuardDropped, extractAttachmentReferences } from "@/body/attachment-check.js";
import { startSpinner, stopSpinner } from "../../../utils/spinner.js";
import { parseWikiCommentArgs } from "./parse-args.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

export const wikiPageCommentEditCommand = new Command("edit")
  .description("위키 페이지 댓글 수정 ($EDITOR 또는 --body 옵션)")
  .argument("[arg1]", "프로젝트 코드 / Dooray Wiki URL (모드별)")
  .argument("[arg2]", "위키 페이지 ID (모드별)")
  .argument("[arg3]", "댓글 ID (positional 3개 모드)")
  .option("--id <pageId>", WIKI_PAGE_ID_OPTION_DESC)
  .option("--url <url>", "Dooray Wiki URL (positional 대신)")
  .option("--project <code>", WIKI_PAGE_PROJECT_OPTION_DESC)
  .option("--comment-id <commentId>", "댓글 ID (positional 대체)")
  .option("--body <text>", "댓글 본문 변경 (- 입력 시 stdin, non-interactive)")
  .option("--body-file <path>", "본문 파일 경로 (- 입력 시 stdin, non-interactive)")
  .option("--no-confirm", "누락 attachment 경고 시 confirm 없이 진행 (자동화용)")
  .action(async (arg1, arg2, arg3, opts) => {
    const parsed = parseWikiCommentArgs(arg1, arg2, arg3, opts);

    const config = await getConfigOrThrow();
    const client = createClient(config);

    const { wikiId, pageId } = await resolveWikiPageInput(client, {
      projectArg: parsed.projectArg,
      pageIdArg: parsed.pageIdArg,
      idOpt: parsed.idOpt,
      urlOpt: parsed.urlOpt,
      project: parsed.projectOpt,
    });

    startSpinner("댓글 조회 중...");
    let existing;
    try {
      const detail = await client.getWikiPageComment(wikiId, pageId, parsed.commentId);
      existing = detail.result;
      stopSpinner(true, "댓글 조회 완료");
    } catch (e) {
      stopSpinner(false);
      throw e;
    }

    let newBody = await readBodyInputOrNull(opts);
    if (newBody == null) {
      newBody = await openInEditor(existing.body.content);
      if (newBody === existing.body.content) {
        process.stdout.write("변경 사항이 없습니다.\n");
        return;
      }
    }

    // 편집기, --body, --body-file 이 합쳐지는 자리다.
    if (!newBody.trim()) {
      throw new DoorayCliError("댓글 본문이 비어 있습니다. 빈 댓글은 저장하지 않습니다.", EXIT_PARAM_ERROR);
    }

    // 댓글의 첨부 목록은 `WikiComment` 에 없다. 기존 본문에서 찾은 파일 표시를 확인 대상으로 삼는다.
    const attachments = extractAttachmentReferences(existing.body.content)
      .map(({ id, label }) => ({ id, name: label }));
    await checkAndGuardDropped(existing.body.content, newBody, attachments, !opts.confirm);

    startSpinner("댓글 수정 중...");
    try {
      await client.updateWikiPageComment(wikiId, pageId, parsed.commentId, {
        body: { content: newBody },
      });
      stopSpinner(true, "댓글 수정 완료");
      process.stdout.write(`댓글이 수정되었습니다: ${parsed.commentId}\n`);
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
  });
