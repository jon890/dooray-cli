import { Command } from "commander";
import { getConfigOrThrow } from "../../../config/store.js";
import { createClient } from "../../../api/dooray-client.js";
import { resolvePostInput } from "../../../resolvers/post-input.js";
import { parseCommentMutationArgs } from "./comment-lookup.js";
import { startSpinner, stopSpinner } from "../../../utils/spinner.js";
import {
  authorizeDeletion,
  promptDeletion,
} from "../../../utils/delete-confirmation.js";
import type { OutputOptions } from "../../../formatters/table.js";
import { emitDeleteResult } from "../../../formatters/file-output.js";

export const commentDeleteCommand = new Command("delete")
  .description("댓글 삭제")
  .argument("[arg1]", "프로젝트 코드 또는 업무·댓글 URL 또는 --id/--url 모드의 댓글 ID")
  .argument("[arg2]", "업무 번호 또는 댓글 ID (모드별)")
  .argument("[arg3]", "댓글 ID (positional 3개 모드)")
  .option("--id <postId>", "Dooray post ID (project/post-number 대신)")
  .option("--url <url>", "업무 URL. #comment-<commentId>가 있으면 댓글 ID 생략 가능")
  .option("--comment-id <commentId>", "댓글 ID (positional 대체)")
  .option("-y, --yes", "확인 없이 삭제 (자동화용)")
  .action(async (arg1, arg2, arg3, opts) => {
    const confirmed = await authorizeDeletion(
      !!opts.yes,
      !!process.stdin.isTTY,
      () => promptDeletion("업무 댓글을 영구 삭제할까요?"),
    );
    if (!confirmed) {
      process.stderr.write("취소되었습니다.\n");
      return;
    }

    const globalOpts = commentDeleteCommand.optsWithGlobals() as OutputOptions;
    const config = await getConfigOrThrow();
    const client = createClient(config);

    const { commentId, ...postInput } = parseCommentMutationArgs(arg1, arg2, arg3, opts);

    startSpinner("댓글 삭제 중...");
    const { projectId, postId } = await resolvePostInput(client, {
      ...postInput,
      argv: process.argv.slice(2),
    });
    await client.deletePostComment(projectId, postId, commentId);
    stopSpinner(true, "댓글 삭제 완료");

    // ADR-031: --json / --quiet / plain 3 모드 분기
    emitDeleteResult(globalOpts, {
      id: commentId,
      jsonKey: "commentId",
      message: `댓글이 삭제되었습니다: ${commentId}`,
    });
  });
