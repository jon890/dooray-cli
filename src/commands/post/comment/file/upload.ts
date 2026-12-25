import { Command } from "commander";
import { getConfigOrThrow } from "../../../../config/store.js";
import { createClient } from "../../../../api/dooray-client.js";
import { resolveCommentFileInput } from "../../../../resolvers/comment-file-input.js";
import { basename } from "node:path";
import { printJson, type OutputOptions } from "../../../../formatters/table.js";
import { startSpinner, stopSpinner } from "../../../../utils/spinner.js";
import { DoorayCliError } from "../../../../utils/errors.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "../../../../utils/exit-codes.js";
import { appendFileReference } from "@/body/comment-files.js";
import { resolveBodyMimeType } from "@/body/body-input.js";
import { checkMarkupSupport } from "@/body/body-markup.js";
import { ensureMe } from "@/resolvers/me.js";

export const uploadCommentFileCommand = new Command("upload")
  .description("댓글에 파일 업로드 (첨부 카드가 아닌 본문 링크로 표시)")
  .argument("[arg1]", "프로젝트 코드 또는 업무·댓글 URL 또는 --id/--url 모드의 댓글 ID")
  .argument("[arg2]", "업무 번호 또는 (`--id`/`--url` 모드일 때) 파일 경로")
  .argument("[arg3]", "댓글 ID (positional 모드)")
  .argument("[arg4]", "파일 경로 (positional 모드)")
  .option("--id <postId>", "Dooray post ID (project/post-number 대신)")
  .option("--url <url>", "업무 URL. #comment-<commentId>가 있으면 댓글 ID 생략 가능")
  .option("--comment-id <logId>", "댓글 ID (positional 대체)")
  .option("--file <path>", "업로드할 파일 경로 (positional 대체)")
  .action(async (arg1, arg2, arg3, arg4, opts) => {
    const globalOpts = uploadCommentFileCommand.optsWithGlobals() as OutputOptions;
    const config = await getConfigOrThrow();
    const client = createClient(config);

    const { projectId, postId, commentId, secondary: filePath } = await resolveCommentFileInput(client, {
      arg1, arg2, arg3, arg4,
      idOpt: opts.id,
      urlOpt: opts.url,
      argv: process.argv.slice(2),
      commentIdOpt: opts.commentId,
      secondaryOpt: opts.file,
      requireSecondary: true,
      secondaryLabel: { positional: "4번째", option: "--file", identifier: "<path>" },
    });

    // Step 0: 댓글 본문 형식을 먼저 판정한다. 업로드 뒤에 거절하면 어디에도
    // 참조되지 않는 파일이 업무에 남는다.
    startSpinner("댓글 조회 중...");
    let commentRes: Awaited<ReturnType<typeof client.getPostComment>>;
    try {
      commentRes = await client.getPostComment(projectId, postId, commentId);
    } catch (error) {
      stopSpinner(false, "");
      throw error;
    }
    const currentBody = commentRes.result.body.content;
    const bodyMimeType = resolveBodyMimeType(commentRes.result.body.mimeType);
    stopSpinner(true, "댓글 조회 완료");

    const check = checkMarkupSupport(bodyMimeType, "file-reference");
    if (!check.supported) throw new DoorayCliError(check.message, EXIT_PARAM_ERROR);

    // 일반 파일 링크는 `dooray://<orgId>/files/<id>` 로 넣는다 (`body/comment-files.ts` 머리 주석, Issue #272).
    // 업로드 뒤에 실패하면 파일만 남으므로 조직 ID 도 업로드 전에 얻는다.
    const { orgId } = await ensureMe(client);

    // Step 1: 파일 업로드
    startSpinner("파일 업로드 중...");
    const uploadRes = await client.uploadPostFile(projectId, postId, filePath);
    const fileId = uploadRes.result.id;
    const fileName = basename(filePath);
    stopSpinner(true, "업로드 완료");

    // Step 2: 댓글 본문에 reference 추가
    startSpinner("댓글 reference 추가 중...");
    try {
      const newBody = appendFileReference(currentBody, fileName, fileId, orgId, bodyMimeType);
      await client.updatePostComment(projectId, postId, commentId, {
        body: { mimeType: bodyMimeType, content: newBody },
      });
      stopSpinner(true, "reference 추가 완료");
    } catch {
      stopSpinner(false, "");
      throw new DoorayCliError(
        `업로드 OK / 댓글 reference 추가 실패. fileId=${fileId} — 'dooray post comment file delete' 또는 수동 PUT 으로 정리하세요.`,
        EXIT_API_ERROR,
      );
    }

    if (globalOpts.json) {
      printJson({ fileId, fileName, commentId });
    } else if (globalOpts.quiet) {
      process.stdout.write(`${fileId}\n`);
    } else {
      process.stdout.write(`업로드 + 댓글 reference 추가: fileId=${fileId}\n`);
    }
  });
