/**
 * 업무 댓글 한 건을 찾고 작성자 이름을 채운다. `post comment get` 이 쓴다.
 */

import type { PostComment } from "@/api/post/types.js";
import type { PostClient } from "@/api/post/types.js";
import type { MemberClient } from "@/api/member/types.js";
import type { ProjectClient } from "@/api/project/types.js";
import { enrichCommentCreators } from "@/formatters/comment-enrich.js";
import { buildMemberNameMap } from "../../../resolvers/member.js";
import { parseCommentUrlInput, resolvePostInput } from "@/resolvers/post-input.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

export interface CommentLookupArgs {
  projectArg?: string;
  postNumberArg?: string;
  commentId: string;
  idOpt?: string;
  urlOpt?: string;
}

export function parseCommentUrlArgs(
  positionals: readonly (string | undefined)[],
  opts: { id?: string; url?: string; commentId?: string },
): CommentLookupArgs | undefined {
  const parsed = parseCommentUrlInput(positionals, opts);
  if (!parsed) return undefined;
  const { remaining, ...target } = parsed;
  if (remaining.some((arg) => arg !== undefined)) {
    throw new DoorayCliError(
      "댓글 URL과 댓글 ID 뒤에 추가 positional 인자를 사용할 수 없습니다.",
      EXIT_PARAM_ERROR,
    );
  }
  return target;
}

/** 수정과 삭제는 앵커가 없는 주소와 --id 모드의 기존 인자 배치를 함께 쓴다. */
export function parseCommentMutationArgs(
  arg1: string | undefined,
  arg2: string | undefined,
  arg3: string | undefined,
  opts: { id?: string; url?: string; commentId?: string },
): CommentLookupArgs {
  const linked = parseCommentUrlArgs([arg1, arg2, arg3], opts);
  if (linked) return linked;

  if (opts.id || opts.url) {
    if (arg2 || arg3) {
      throw new DoorayCliError(
        "--id/--url 모드에서는 댓글 ID 외 추가 positional 인자를 받지 않습니다. --comment-id 옵션 사용을 권장합니다.",
        EXIT_PARAM_ERROR,
      );
    }
    const commentId = opts.commentId ?? arg1;
    if (!commentId) throw new DoorayCliError("<comment-id>가 필요합니다.", EXIT_PARAM_ERROR);
    return { commentId, idOpt: opts.id, urlOpt: opts.url };
  }

  const commentId = opts.commentId ?? arg3;
  if (!commentId) {
    throw new DoorayCliError(
      arg1 && !arg2
        ? "URL/--id 모드에서는 --comment-id 옵션이 필요합니다."
        : "<comment-id>가 필요합니다. positional 3번째 또는 --comment-id 옵션을 사용하세요.",
      EXIT_PARAM_ERROR,
    );
  }
  return { projectArg: arg1, postNumberArg: arg2, commentId };
}

/** 입력으로 업무를 풀고 댓글 한 건을 조회한다. 작성자 이름은 채우지 않은 서버 응답 그대로다. */
export async function fetchPostComment(
  client: PostClient & ProjectClient,
  args: CommentLookupArgs,
  argv: string[],
): Promise<{ projectId: string; comment: PostComment }> {
  const resolved = await resolvePostInput(client, {
    projectArg: args.projectArg,
    postNumberArg: args.postNumberArg,
    idOpt: args.idOpt,
    urlOpt: args.urlOpt,
    argv,
  });
  const detail = await client.getPostComment(resolved.projectId, resolved.postId, args.commentId);
  return { projectId: resolved.projectId, comment: detail.result };
}

/**
 * 작성자 이름을 채운 댓글. 이름 조회가 실패하면 이름 없이 돌려준다(comment list 와 같은 정책).
 * `--json` 은 서버 응답 원형을 지켜야 하므로 부르는 쪽이 이 함수를 거치지 않는다.
 */
export async function withCreatorNames(
  client: MemberClient,
  projectId: string,
  comment: PostComment,
): Promise<PostComment> {
  let nameMap = new Map<string, string>();
  try {
    nameMap = await buildMemberNameMap(client, projectId);
  } catch {
    // enrich 실패 시 빈 이름으로 폴백
  }
  return enrichCommentCreators([comment], nameMap)[0]!;
}
