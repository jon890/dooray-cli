/**
 * post create·edit 와 post comment add·edit 가 본문을 보내기 전에 거치는 업무 링크 검사.
 *
 * 옵션 등록과 결과 출력만 여기 둔다. 판정은 `resolvers/link-check.ts` 가 맡는다.
 *
 * 에이전트가 본문을 직접 조립하며 대괄호가 든 제목, 웹 주소 링크, 다른 업무의 postId 를 되풀이해 넣었고
 * 스킬 문서에 규칙을 적어도 반복됐다. 경고만 하고 보내지 않는 것은, 깨진 링크가 이미 등록된 뒤가 되고
 * 에이전트가 stderr 경고를 흘려 읽기 때문이다. 종료 코드를 일반 입력 오류(3)와 나눈 것은
 * 본문만 고쳐 다시 보내면 되는 경우를 호출자가 구별하게 하려는 것이다.
 */

import type { Command } from "commander";
import type { Config } from "@/config/types.js";
import type { PostClient } from "@/api/post/types.js";
import type { MemberClient } from "@/api/member/types.js";
import { MARKDOWN_MIME } from "@/body/body-input.js";
import type { TaskLinkInput } from "@/body/task-link.js";
import { checkTaskLinks, hasTaskLinks, type LinkIssue } from "@/resolvers/link-check.js";
import { ensureMe } from "@/resolvers/me.js";
import { stopSpinner } from "@/utils/spinner.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_LINK_CHECK_ERROR } from "@/utils/exit-codes.js";

export interface LinkCheckCliOptions {
  /** `--no-link-check` 를 주면 false 다. */
  linkCheck?: boolean;
  fixLinks?: boolean;
}

export function addLinkCheckOptions(cmd: Command): Command {
  return cmd
    .option("--fix-links", "본문 업무 링크의 대괄호와 업무 웹 주소를 고쳐서 보낸다 (번호가 다른 링크는 고치지 않고 멈춘다)")
    .option("--no-link-check", "본문 업무 링크 검사를 끈다");
}

/**
 * 본문의 업무 링크를 검사하고 보낼 본문을 돌려준다.
 * 고치지 못한 문제가 있으면 종료 코드 7 로 멈춘다. 조회 실패는 경고만 한다.
 * `knownPosts` 는 `--link-task` 로 링크를 만들며 이미 조회한 업무다. 그 업무는 다시 조회하지 않는다.
 */
export async function runLinkCheck(
  client: PostClient & MemberClient,
  config: Pick<Config, "tenantName">,
  body: string,
  opts: LinkCheckCliOptions,
  mimeType: string = MARKDOWN_MIME,
  knownPosts: readonly TaskLinkInput[] = [],
): Promise<string> {
  // text/html 본문은 마크다운 링크를 쓰지 않는다.
  if (opts.linkCheck === false || mimeType !== MARKDOWN_MIME) return body;
  const tenantName = config.tenantName || undefined;
  if (!hasTaskLinks(body, tenantName)) return body;

  // 내 조직 ID 는 웹 주소를 바꿀 때만 필요하다. 정상 링크만 있는 본문이 계정 조회 실패로 막히지 않게 미룬다.
  let orgId: Promise<string> | undefined;
  const getOrgId = (): Promise<string> => (orgId ??= ensureMe(client).then((me) => me.orgId));
  const result = await checkTaskLinks(client, body, {
    getOrgId,
    tenantName,
    knownPosts,
    fix: !!opts.fixLinks,
  });

  for (const w of result.warnings) process.stderr.write(`⚠  ${w}\n`);
  if (result.fixed.length > 0) {
    process.stderr.write(`업무 링크 ${result.fixed.length}개를 고쳐서 보냅니다.\n`);
    for (const issue of result.fixed) process.stderr.write(`  ${issue.suggestion}\n`);
  }

  if (result.errors.length > 0) {
    stopSpinner(false);
    throw new DoorayCliError(formatErrors(result.errors), EXIT_LINK_CHECK_ERROR);
  }
  return result.body;
}

function formatErrors(errors: LinkIssue[]): string {
  const lines = [`본문의 업무 링크 ${errors.length}개가 형식에 맞지 않아 보내지 않았습니다.`];
  for (const e of errors) {
    lines.push(`  링크: ${e.original}`);
    lines.push(`  이유: ${e.message}`);
    lines.push(`  고친 꼴: ${e.suggestion}`);
  }
  const hints: string[] = [];
  if (errors.some((e) => e.fixable)) hints.push("--fix-links 를 주면 대괄호와 웹 주소를 고쳐서 보냅니다.");
  if (errors.some((e) => !e.fixable)) hints.push("번호가 다르거나 조회하지 못한 링크는 본문을 직접 고칩니다.");
  hints.push("검사를 끄려면 --no-link-check 를 줍니다.");
  return [...lines, ...hints].join("\n");
}
