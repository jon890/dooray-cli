import type { PostClient } from "@/api/post/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../utils/exit-codes.js";

/** 업무 번호를 postId 로 바꾼다. 업무는 수시로 바뀌므로 캐시하지 않고 매번 조회한다. */
export async function resolvePost(
  client: PostClient,
  projectId: string,
  postNumber: number,
): Promise<string> {
  const res = await client.getPosts(projectId, {
    postNumber: String(postNumber),
  });

  if (res.result.length === 0) {
    throw new DoorayCliError(
      `업무를 찾을 수 없습니다: #${postNumber}`,
      EXIT_PARAM_ERROR,
    );
  }

  return res.result[0].id;
}
