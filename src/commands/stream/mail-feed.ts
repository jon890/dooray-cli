/**
 * `stream mail-index` 가 웹 피드의 메일 항목을 시작 시각부터 끝까지 모으는 흐름과 도착 시각을 맞추는 규칙.
 *
 * `stream list` 의 `fetchStreams` 와 달리 끝까지 읽지 못하면 부분 결과를 돌려주지 않고 던진다.
 * 끝 판단과 실패 규칙의 근거는 docs/features/stream-mail-index/spec.md 의 DECISION5, DECISION14 다.
 */

import type { MailIndexEntry, StreamClient } from "@/api/stream/types.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR } from "@/utils/exit-codes.js";
import { cursorToMs, MAX_PAGES, SINCE_STOP_MARGIN_MS } from "./feed.js";

/** 한 번에 받을 카드 수. 공식 문서의 size 최댓값이다. */
export const MAIL_INDEX_PAGE_SIZE = 200;

const ARRIVAL = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

export interface ArrivalTime {
  /** `YYYY-MM-DDTHH:mm:ss+09:00` 모양. */
  text: string;
  /** 소수 초까지 살린 epoch 밀리초. 시작 시각 비교에 쓴다. */
  ms: number;
}

/**
 * 서버의 도착 시각을 초 단위와 콜론 있는 오프셋으로 맞춘다. `Z` 는 `+00:00` 이다.
 * 오프셋이 없거나 시각으로 읽을 수 없으면 undefined.
 */
export function normalizeArrivalTime(value: string | undefined): ArrivalTime | undefined {
  if (value == null) return undefined;
  const m = ARRIVAL.exec(value);
  if (!m) return undefined;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return undefined;
  const offset = m[2] === "Z" ? "+00:00" : m[2].includes(":") ? m[2] : `${m[2].slice(0, 3)}:${m[2].slice(3)}`;
  return { text: `${m[1]}${offset}`, ms };
}

export interface MailIndexItem {
  id: string;
  createdAt: string;
  subject: string;
  folder: { id: string; name: string };
}

function incomplete(reason: string): DoorayCliError {
  return new DoorayCliError(`메일 목록을 끝까지 읽지 못했습니다: ${reason}`, EXIT_API_ERROR);
}

function toItem(mail: MailIndexEntry): { item: MailIndexItem; ms: number } {
  const at = normalizeArrivalTime(mail.createdAt);
  if (!at) throw incomplete(`메일 ${mail.id} 의 도착 시각이 없거나 읽을 수 없습니다`);
  return { item: { id: mail.id, createdAt: at.text, subject: mail.subject, folder: mail.folder }, ms: at.ms };
}

/**
 * 도착 시각이 `sinceMs` 이상인 메일을 서버 순서대로 모은다. 같은 메일 ID 는 처음 것만 남긴다.
 * 카드가 없는 페이지가 오거나 커서가 시작 시각보다 여유 이상 앞서면 끝까지 읽은 것이다.
 * 커서가 없거나 읽을 수 없을 때, 같은 커서가 되풀이될 때, 페이지 상한에 닿을 때는 종료 코드 1 로 던진다.
 */
export async function fetchMailIndex(client: StreamClient, sinceMs: number): Promise<MailIndexItem[]> {
  if (!client.getMailIndexPage) throw new DoorayCliError("메일 색인 조회는 웹 방식에서만 동작합니다.", EXIT_API_ERROR);
  const items: MailIndexItem[] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();
  let before: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await client.getMailIndexPage({ size: MAIL_INDEX_PAGE_SIZE, before });
    if (res.cards === 0) return items;
    for (const mail of res.mails) {
      const { item, ms } = toItem(mail);
      if (ms < sinceMs || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      items.push(item);
    }
    const cursorMs = cursorToMs(res.cursor);
    if (res.cursor == null || cursorMs == null) throw incomplete("다음 페이지 커서가 없거나 읽을 수 없습니다");
    if (cursorMs < sinceMs - SINCE_STOP_MARGIN_MS) return items;
    if (seenCursors.has(res.cursor)) throw incomplete("같은 커서가 되풀이됐습니다");
    seenCursors.add(res.cursor);
    before = res.cursor;
  }
  throw incomplete(`페이지 ${MAX_PAGES}개에서 멈췄습니다`);
}
