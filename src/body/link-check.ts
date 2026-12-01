/**
 * 본문을 직접 조립한 업무 링크를 찾아 형식 문제를 판정하고 고친 꼴을 만든다 (ADR-085).
 *
 * 업무 조회가 필요한 판정(번호 대조, 웹 주소 변환의 workflow)은 `resolvers/link-check.ts` 가 맡는다.
 * 이 파일은 API 를 모르고 문자열만 다룬다.
 */

import { parseDoorayTaskUrl } from "@/utils/dooray-url.js";
import { buildLink } from "./body-markup.js";
import { MARKDOWN_MIME } from "./body-input.js";

export type TaskLinkKind = "dooray" | "web";

/** 본문에서 찾은 업무 링크 하나. `start`·`end` 는 `[` 부터 `)` 까지의 위치다. */
export interface FoundTaskLink {
  start: number;
  end: number;
  raw: string;
  text: string;
  url: string;
  title?: string;
  /**
   * 표시 글에서 인라인 코드와 이스케이프한 대괄호를 공백으로 가린 사본. `text` 와 길이가 같다.
   * 여기 남은 대괄호만 고쳐야 할 대괄호다. 코드 속 대괄호는 그대로 보여야 해서다.
   */
  labelMask: string;
  /** 표시 글 뒤 `](..)` 부분 그대로. 표시 글만 고칠 때 주소와 제목의 원래 표기를 지킨다. */
  tail: string;
  postId: string;
  kind: TaskLinkKind;
  /** `dooray://` 링크에 든 조직 ID. 웹 주소 링크에는 없다. */
  orgId?: string;
}

// `](url)` 또는 `](url "title")`. 표시 글의 시작 `[` 는 뒤에서 앞으로 짝을 맞춰 찾는다.
// 표시 글에 대괄호가 섞이면 정규식 하나로는 시작을 정할 수 없어서다.
// 주소는 그대로 쓰거나 `<..>` 로 감싸고, 제목은 `".."`, `'..'`, `(..)` 셋 중 하나로 감싼다.
const LINK_TAIL_RE =
  /\]\(\s*(?:<([^<>\n]+)>|([^\s()<>"']+))(?:\s+(?:"([^"]*)"|'([^']*)'|\(([^()]*)\)))?\s*\)/g;
const DOORAY_TASK_URL_RE = /^dooray:\/\/(\d+)\/tasks\/(\d+)$/;

/**
 * `tenantName` 이 있으면 그 테넌트의 웹 주소만 업무 링크로 본다.
 * 다른 테넌트의 업무는 내 orgId 로 바꿀 수 없어서다. 없으면 `*.dooray.com` 을 모두 본다.
 *
 * 코드 블록과 인라인 코드 안의 링크는 예시라서 보지 않는다.
 * 역슬래시로 이스케이프한 대괄호는 링크의 시작과 끝으로 세지 않는다.
 */
export function findTaskLinks(body: string, tenantName?: string): FoundTaskLink[] {
  const links: FoundTaskLink[] = [];
  const masked = maskNonLinkRegions(body);
  for (const m of masked.matchAll(LINK_TAIL_RE)) {
    const closeIdx = m.index;
    const end = closeIdx + m[0].length;
    // 위치는 가린 사본에서 찾고, 값은 원문에서 읽는다.
    const tail = new RegExp(LINK_TAIL_RE.source).exec(body.slice(closeIdx, end));
    if (!tail) continue;
    const url = tail[1] ?? tail[2];
    const title = tail[3] ?? tail[4] ?? tail[5];
    const target = classifyTaskUrl(url, tenantName);
    if (!target) continue;
    const openIdx = findOpenBracket(masked, closeIdx);
    if (openIdx < 0) continue;
    // 이미지 링크(`![..](..)`)는 업무 링크가 아니다.
    if (openIdx > 0 && body[openIdx - 1] === "!") continue;
    links.push({
      start: openIdx,
      end,
      raw: body.slice(openIdx, end),
      text: body.slice(openIdx + 1, closeIdx),
      labelMask: masked.slice(openIdx + 1, closeIdx),
      tail: body.slice(closeIdx, end),
      url,
      ...(title !== undefined && { title }),
      postId: target.postId,
      kind: target.kind,
      ...(target.orgId !== undefined && { orgId: target.orgId }),
    });
  }
  return links;
}

/**
 * 링크 검색에서 뺄 곳을 공백으로 가린 사본을 만든다. 길이와 줄바꿈은 원문과 같다.
 * 가리는 곳은 펜스 코드 블록, 인라인 코드, 역슬래시로 이스케이프한 대괄호다.
 */
function maskNonLinkRegions(body: string): string {
  const chars = body.split("");
  const blank = (from: number, to: number): void => {
    for (let i = from; i < to; i++) if (chars[i] !== "\n") chars[i] = " ";
  };

  // 펜스 코드 블록. 닫는 펜스가 없으면 본문 끝까지 코드다.
  const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
  let lineStart = 0;
  let fence: { ch: string; len: number; start: number } | null = null;
  while (lineStart <= body.length) {
    const nl = body.indexOf("\n", lineStart);
    const lineEnd = nl < 0 ? body.length : nl;
    const line = body.slice(lineStart, lineEnd);
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence.ch && close[1].length >= fence.len) {
        blank(fence.start, lineEnd);
        fence = null;
      }
    } else {
      const open = FENCE_RE.exec(line);
      // 백틱 펜스의 info 문자열에는 백틱이 올 수 없다. 있으면 펜스가 아니라 인라인 코드다.
      const isFence = open != null && !(open[1][0] === "`" && line.slice(open[0].length).includes("`"));
      if (open && isFence) fence = { ch: open[1][0], len: open[1].length, start: lineStart };
    }
    if (nl < 0) break;
    lineStart = nl + 1;
  }
  if (fence) blank(fence.start, body.length);

  // 인라인 코드. 여는 백틱 묶음은 같은 문단 안에서 처음 만나는 같은 길이의 묶음과 짝을 짓는다.
  // 인라인 코드는 빈 줄을 넘지 못한다. 짝이 없으면 그 묶음은 글자로 두고 다음 묶음부터 다시 찾는다.
  let text = chars.join("");
  const runs = [...text.matchAll(/`+/g)].map((t) => ({ at: t.index, len: t[0].length }));
  for (let i = 0; i < runs.length; ) {
    const opener = runs[i];
    const paraEnd = paragraphEnd(text, opener.at);
    const j = isEscaped(text, opener.at)
      ? -1
      : runs.findIndex((r, k) => k > i && r.len === opener.len && r.at < paraEnd);
    if (j < 0) {
      i++;
      continue;
    }
    blank(opener.at, runs[j].at + runs[j].len);
    i = j + 1;
  }

  // 역슬래시로 이스케이프한 대괄호.
  text = chars.join("");
  for (let i = 0; i < text.length; i++) {
    if ((text[i] === "[" || text[i] === "]") && isEscaped(text, i)) chars[i] = " ";
  }
  return chars.join("");
}

/** `idx` 의 글자 앞에 역슬래시가 홀수 개 있는지. */
function isEscaped(text: string, idx: number): boolean {
  let n = 0;
  for (let i = idx - 1; i >= 0 && text[i] === "\\"; i--) n++;
  return n % 2 === 1;
}

function classifyTaskUrl(
  url: string,
  tenantName?: string,
): { postId: string; kind: TaskLinkKind; orgId?: string } | null {
  const dooray = DOORAY_TASK_URL_RE.exec(url);
  if (dooray) return { postId: dooray[2], kind: "dooray", orgId: dooray[1] };
  const postId = parseDoorayTaskUrl(url);
  if (!postId) return null;
  if (tenantName) {
    const host = /^https?:\/\/([^/]+)/i.exec(url)?.[1]?.toLowerCase();
    if (host !== `${tenantName.toLowerCase()}.dooray.com`) return null;
  }
  return { postId, kind: "web" };
}

/**
 * `closeIdx` 의 `]` 와 짝인 `[` 를 같은 문단 안에서 찾는다.
 * 마크다운의 표시 글은 줄을 넘을 수 있고 빈 줄은 넘지 못해서다.
 * 짝이 맞지 않으면(표시 글에 `]` 만 더 있으면) 앞 링크가 끝난 뒤의 첫 `[` 를 쓴다.
 */
function findOpenBracket(body: string, closeIdx: number): number {
  const lineStart = paragraphStart(body, closeIdx);
  let depth = 0;
  for (let i = closeIdx; i >= lineStart; i--) {
    const ch = body[i];
    if (ch === "]") depth++;
    else if (ch === "[") {
      depth--;
      if (depth === 0) return i;
    }
  }
  const segmentStart = Math.max(lineStart, body.lastIndexOf(")", closeIdx) + 1);
  const first = body.indexOf("[", segmentStart);
  return first >= 0 && first < closeIdx ? first : -1;
}

/** `idx` 가 든 문단이 끝나는 위치. 다음 빈 줄의 시작이고, 없으면 본문 끝이다. */
function paragraphEnd(body: string, idx: number): number {
  const m = /\n[ \t]*(?:\n|$)/.exec(body.slice(idx));
  return m ? idx + m.index : body.length;
}

/** `idx` 가 든 문단의 시작 위치. 공백만 있는 줄이 문단을 나눈다. */
function paragraphStart(body: string, idx: number): number {
  let nl = body.lastIndexOf("\n", idx - 1);
  while (nl >= 0) {
    const prevNl = body.lastIndexOf("\n", nl - 1);
    if (body.slice(prevNl + 1, nl).trim() === "") return nl + 1;
    nl = prevNl;
  }
  return 0;
}

// 역슬래시가 짝수 개(0개 포함) 앞에 붙은 대괄호. 홀수 개면 이스케이프한 것이다.
const UNESCAPED_BRACKET_RE = /(^|[^\\])((?:\\\\)*)([[\]])/g;

/** 표시 글에 고쳐야 할 대괄호가 있는지. 인라인 코드 속과 이스케이프한 대괄호는 세지 않는다. */
export function labelHasBrackets(link: Pick<FoundTaskLink, "labelMask">): boolean {
  return /[[\]]/.test(link.labelMask);
}

/** 표시 글에서 고쳐야 할 대괄호만 엔티티로 바꾼다. 인라인 코드 속 대괄호는 그대로 둔다. */
export function escapeLabelBrackets(link: Pick<FoundTaskLink, "text" | "labelMask">): string {
  let out = "";
  for (let i = 0; i < link.text.length; i++) {
    const m = link.labelMask[i];
    out += m === "[" ? "&#91;" : m === "]" ? "&#93;" : link.text[i];
  }
  return out;
}

/**
 * 이스케이프하지 않은 대괄호만 엔티티로 바꾼다.
 * 이미 쓴 `&#91;` 같은 엔티티를 다시 바꾸지 않으려고 `&` 는 두지 않는다.
 */
export function escapeBrackets(text: string): string {
  // 이웃한 대괄호(`]]`)는 앞 치환이 앞 글자를 먹으므로 바뀌지 않을 때까지 되풀이한다.
  let prev: string;
  let out = text;
  do {
    prev = out;
    out = out.replace(UNESCAPED_BRACKET_RE, (_all, before: string, slashes: string, br: string) =>
      before + slashes + (br === "[" ? "&#91;" : "&#93;"));
  } while (out !== prev);
  return out;
}

/** 표시 글 앞의 「프로젝트/번호」. 그 꼴로 시작하지 않으면 null 이다. */
export function parseLinkTextRef(text: string): { projectCode: string; number: number } | null {
  const m = /^\s*([^\s/[\]]+)\/(\d+)(?=\s|$)/.exec(text);
  if (!m) return null;
  return { projectCode: m[1], number: Number(m[2]) };
}

/** 업무 링크 한 줄을 `dooray://` 꼴로 만든다. */
export function buildDoorayTaskLink(
  text: string,
  orgId: string,
  postId: string,
  workflowClass?: string,
): string {
  return buildLink(MARKDOWN_MIME, {
    text,
    url: `dooray://${orgId}/tasks/${postId}`,
    title: workflowClass || undefined,
  });
}

export interface BodyReplacement {
  start: number;
  end: number;
  replacement: string;
}

/** 위치가 겹치지 않는 치환을 뒤에서부터 적용한다. */
export function applyReplacements(body: string, replacements: BodyReplacement[]): string {
  return [...replacements]
    .sort((a, b) => b.start - a.start)
    .reduce((acc, r) => acc.slice(0, r.start) + r.replacement + acc.slice(r.end), body);
}
