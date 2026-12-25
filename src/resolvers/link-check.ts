/**
 * 본문의 업무 링크를 업무 조회로 대조하고, 고칠 수 있는 것은 고친 본문을 돌려준다.
 *
 * 문자열 판정은 `body/link-check.ts` 가 맡는다. 이 파일은 조회만 더한다. 쓰기는 하지 않는다.
 *
 * 번호가 다른 링크는 `--fix-links` 로도 고치지 않는다. 틀린 쪽이 표시 글인지 postId 인지 알 수 없다.
 * 조회 실패는 막지 않고 경고만 하므로, 권한 없는 업무의 잘못된 번호는 지나간다.
 */

import type { PostClient } from "@/api/post/types.js";
import type { TaskLinkInput } from "@/body/task-link.js";
import {
  applyReplacements,
  buildDoorayTaskLink,
  escapeBrackets,
  escapeLabelBrackets,
  findTaskLinks,
  labelHasBrackets,
  parseLinkTextRef,
  type BodyReplacement,
} from "@/body/link-check.js";

export type LinkIssueKind = "bracket" | "web-url" | "number-mismatch";

export interface LinkIssue {
  kinds: LinkIssueKind[];
  /** 본문에 있던 링크 그대로. */
  original: string;
  /** 고친 꼴 한 줄. 번호가 다르면 그 postId 의 실제 업무로 만든 링크다. */
  suggestion: string;
  message: string;
  /** `--fix-links` 로 고칠 수 있는지. 번호 불일치와, 조회하지 못한 웹 주소는 고칠 수 없다. */
  fixable: boolean;
}

export interface LinkCheckResult {
  /** 고칠 수 있는 문제를 고친 본문. `fix` 가 거짓이면 입력 그대로다. */
  body: string;
  /** 보내기 전에 멈춰야 하는 문제. `fix` 가 참이면 고치지 못한 것만 남는다. */
  errors: LinkIssue[];
  /** `fix` 로 고친 문제. */
  fixed: LinkIssue[];
  warnings: string[];
}

export interface LinkCheckOptions {
  /**
   * 내 조직 ID. 업무 웹 주소를 `dooray://` 로 바꿀 때만 부른다.
   * `dooray://` 링크는 링크에 든 조직 ID 를 쓰므로, 정상 링크만 있는 본문은 내 계정을 조회하지 않는다.
   */
  getOrgId: () => Promise<string>;
  tenantName?: string;
  /** 이미 조회한 업무. `--link-task` 로 링크를 만들며 가져온 업무를 다시 조회하지 않으려고 받는다. */
  knownPosts?: readonly TaskLinkInput[];
  fix: boolean;
}

/** 업무 링크가 하나도 없으면 조회하지 않는다. */
export function hasTaskLinks(body: string, tenantName?: string): boolean {
  return findTaskLinks(body, tenantName).length > 0;
}

export async function checkTaskLinks(
  client: Pick<PostClient, "getPostStandalone">,
  body: string,
  opts: LinkCheckOptions,
): Promise<LinkCheckResult> {
  const links = findTaskLinks(body, opts.tenantName);
  const warnings: string[] = [];
  const posts = new Map((opts.knownPosts ?? []).map((p) => [p.postId, p] as const));
  const toLookup = [...new Set(links.map((l) => l.postId))].filter((id) => !posts.has(id));
  for (const [id, p] of await lookupPosts(client, toLookup, warnings)) posts.set(id, p);

  const errors: LinkIssue[] = [];
  const fixed: LinkIssue[] = [];
  const replacements: BodyReplacement[] = [];

  for (const link of links) {
    const kinds: LinkIssueKind[] = [];
    const reasons: string[] = [];
    const post = posts.get(link.postId);

    if (labelHasBrackets(link)) {
      kinds.push("bracket");
      reasons.push("표시 글의 대괄호를 &#91; &#93; 로 바꾸지 않았습니다");
    }
    if (link.kind === "web") {
      kinds.push("web-url");
      reasons.push("업무 웹 주소 대신 dooray://<orgId>/tasks/<postId> \"<workflow>\" 꼴을 씁니다");
    }

    const textRef = parseLinkTextRef(link.text);
    const mismatch =
      post != null && textRef != null &&
      (textRef.projectCode !== post.projectCode || textRef.number !== post.number);
    if (mismatch) {
      kinds.push("number-mismatch");
      reasons.push(
        `표시 글은 ${textRef.projectCode}/${textRef.number} 인데 postId ${link.postId} 는 ` +
          `${post.projectCode}/${post.number} 업무입니다. postId 를 확인합니다`,
      );
    }

    if (kinds.length === 0) continue;

    const orgId = link.orgId ?? (await opts.getOrgId());
    const fixedText = escapeLabelBrackets(link);
    const fixedLink =
      link.kind === "web"
        ? buildDoorayTaskLink(fixedText, orgId, link.postId, post?.workflowClass)
        : `[${fixedText}${link.tail}`;
    const suggestion = mismatch && post
      ? buildDoorayTaskLink(
          `${post.projectCode}/${post.number} ${escapeBrackets(post.subject)}`,
          orgId,
          post.postId,
          post.workflowClass,
        )
      : fixedLink;
    // 웹 주소를 조회하지 못하면 workflow 를 모르고 postId 가 맞는지도 모른다. 추측해 고치지 않는다.
    const webUnresolved = link.kind === "web" && post == null;
    if (webUnresolved) reasons.push("업무를 조회하지 못해 자동으로 고치지 않습니다");
    const fixable = !mismatch && !webUnresolved;

    const issue: LinkIssue = {
      kinds,
      original: link.raw,
      suggestion,
      message: reasons.join(". "),
      fixable,
    };
    if (opts.fix && fixable) {
      fixed.push(issue);
      replacements.push({ start: link.start, end: link.end, replacement: fixedLink });
    } else {
      errors.push(issue);
    }
  }

  return { body: applyReplacements(body, replacements), errors, fixed, warnings };
}

async function lookupPosts(
  client: Pick<PostClient, "getPostStandalone">,
  postIds: string[],
  warnings: string[],
): Promise<Map<string, TaskLinkInput>> {
  const entries = await Promise.all(
    postIds.map(async (postId) => {
      try {
        const { result } = await client.getPostStandalone(postId);
        const post: TaskLinkInput = {
          projectCode: result.project.code,
          number: result.number,
          postId: result.id,
          subject: result.subject,
          workflowClass: result.workflowClass,
        };
        return [postId, post] as const;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        warnings.push(`업무 링크의 postId ${postId} 를 조회하지 못해 번호를 확인하지 않았습니다: ${reason}`);
        return null;
      }
    }),
  );
  return new Map(entries.filter((e): e is readonly [string, TaskLinkInput] => e != null));
}
