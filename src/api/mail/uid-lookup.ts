/**
 * mail id 의 시각으로 후보를 찾아 유일한 IMAP UID 를 고른다. 연결과 잠금은 호출자가 관리한다.
 *
 * 메일 웹 주소(`/mail/systems/<폴더>/<mail id>`)의 mail id 는 IMAP UID 와 체계가 다르고, Dooray 에는 메일 조회 REST API 가 없다.
 * 대신 mail id 에 도착 시각이 들어 있다. `(도착 시각 ms - 2010-01-01T00:00:00Z) × 2^23 + 일련번호` 다
 * (풀이는 `utils/dooray-id.ts`). 실제 주소 두 건에서 되돌린 시각과 IMAP 도착 시각의 차이는 336ms, 245ms 였다.
 *
 * 쓰지 않는 방법:
 * - `X-Dooray-Mail-Id` 헤더: 받은 메일함의 약 17% 에만 붙고, 공유받은 주소의 id 와 값이 다르다.
 *   `HEADER x-dooray-mail-id <값>` 검색은 빈 결과다(같은 형식의 `message-id` 검색은 동작하므로 색인하지 않는 것이다).
 *   헤더만 받아 직접 훑는 비용은 200통 약 7초, 1000통 약 67초다.
 * - 사서함 전체의 도착 시각을 받아 선형 탐색: 3879통에 약 2분.
 * - UID 이분 탐색: UID 가 도착 순서대로 는다는 전제가 필요하다. 받은 메일함 3879통에서 역전은 1건
 *   (2023년에 다른 폴더에서 옮겨진 것으로 보인다)이었다. 일자 필터는 서버가 도착 시각으로 고르므로 이 전제가 없다.
 *
 * 일자 필터의 범위 (Issue #164, 2026-09):
 * - `SEARCH SINCE`/`BEFORE` 는 일자 단위라 앞뒤 하루보다 좁힐 수 없다.
 * - `imapflow` 는 `BEFORE` 에 넘긴 Date 의 UTC 시각이 00:00:00.000Z 가 아니면 하루를 더한다
 *   (`lib/search-compiler.js` 의 `processDateField`). 일자는 서버 시간대가 아니라 `toISOString()`, 즉 UTC 기준이다.
 * - 그래서 실제로 받는 것은 대상일의 전날, 당일, 다음 날의 UTC 사흘치다. 서버 internal date 의 시간대가 어긋나도
 *   이 폭이 흡수한다. 후보 수는 하루치가 아니라 사흘치로 가늠한다.
 *
 * 측정 (INBOX 4101통, 대상 UID 를 사서함의 여러 위치에서 골랐다):
 *   도착     이분 탐색            일자 필터
 *   2023-01  왕복 14회, 2659ms    왕복 2회, 252ms, 후보 12통
 *   2024-08  왕복 14회, 1945ms    왕복 2회, 135ms, 후보 8통
 *   2026-02  왕복 14회, 1784ms    왕복 2회, 163ms, 후보 13통
 *   2026-09  왕복 14회, 2589ms    왕복 2회, 172ms, 후보 14통
 * 왕복 수는 `1 + ceil(후보 수 / 배치 크기)` 라 사서함 크기와는 무관하지만 후보 수와는 무관하지 않다.
 *
 * 시각이 맞아도 같은 메일이라는 보장은 없다. 원래 메일이 옮겨졌거나 삭제되고 같은 시각의 다른 메일만 남으면
 * 그 UID 가 반환된다(IMAP 대역으로 재현했다). 그래서 되돌릴 수 없는 답장은 원본 확인을 거친다(`commands/mail/reply.ts`).
 */
import type { ImapFlow, FetchMessageObject } from "imapflow";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";

// SEARCH SINCE/BEFORE 는 일자 단위라 질의에 앞뒤 하루씩을 준다.
// imapflow 가 정각이 아닌 BEFORE 를 하루 밀므로 실제로 받는 것은 UTC 사흘치다.
const MAIL_ID_SEARCH_DAY_MARGIN_MS = 24 * 60 * 60 * 1000;
// 후보 UID 를 fetch 에 넘길 때 한 번에 묶는 개수. UID 문자열이 길어져 서버가 거절하는 것을 막는다.
const MAIL_ID_FETCH_BATCH = 500;
// 후보가 이보다 많으면 UID 를 고르지 않고 중단한다.
// 상한이 없으면 하루에 수천 통이 오는 사서함에서 왕복과 전송량이 이분 탐색보다 나빠진다.
// 위 측정에서 후보가 8통에서 14통이었으므로 2000 은 그보다 충분히 크고,
// 상한에서의 왕복 1 + 2000/500 = 5 회가 이분 탐색의 14회보다 적다.
const MAIL_ID_CANDIDATE_LIMIT = 2000;
const INBOX_SEARCH_HINT = '받은 메일함(INBOX) 대체 조회: dooray mail list --search "<제목 일부>"';

export interface MailIdCandidate {
  uid: number;
  subject: string;
  from: string;
  date: Date | null;
}

function formatEnvelopeAddress(
  address: { name?: string | null; address?: string | null } | undefined,
): string {
  if (!address) return "(unknown)";
  return `${address.name || ""} <${address.address || ""}>`;
}

function readInternalDate(value: FetchMessageObject["internalDate"], mailbox: string): Date {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw buildIncompleteLookupError(mailbox);
  }
  return date;
}

function buildMailIdCandidate(msg: FetchMessageObject, mailbox: string): MailIdCandidate {
  const envelope = msg.envelope ?? null;
  return {
    uid: msg.uid,
    subject: envelope?.subject ?? "(제목 없음)",
    from: envelope?.from?.[0] ? formatEnvelopeAddress(envelope.from[0]) : "(unknown)",
    date: readInternalDate(msg.internalDate, mailbox),
  };
}

function sanitizeCandidateText(value: string): string {
  return sanitizeForTerminal(value).replace(/[\x80-\x9F\u2028\u2029]/g, "?");
}

function formatMailCandidate(candidate: MailIdCandidate): string {
  return [
    `  UID: ${candidate.uid}`,
    `  도착 시각: ${candidate.date?.toISOString() ?? "(unknown)"}`,
    `  보낸사람: ${sanitizeCandidateText(candidate.from)}`,
    `  제목: ${sanitizeCandidateText(candidate.subject)}`,
  ].join("\n");
}

async function fetchMailIdCandidates(
  client: ImapFlow,
  uidList: number[],
  mailbox: string,
): Promise<MailIdCandidate[]> {
  const candidates: MailIdCandidate[] = [];
  if (uidList.length === 0) return candidates;

  const uidSet = uidList.join(",");
  const pendingUids = new Set(uidList);
  for await (const msg of client.fetch(
    uidSet,
    { uid: true, envelope: true, internalDate: true },
    { uid: true },
  )) {
    if (!pendingUids.delete(msg.uid)) throw buildIncompleteLookupError(mailbox);
    candidates.push(buildMailIdCandidate(msg, mailbox));
  }

  if (pendingUids.size > 0) throw buildIncompleteLookupError(mailbox);

  candidates.sort((a, b) => a.uid - b.uid);
  return candidates;
}

function isCandidateMatch(candidate: MailIdCandidate, wantSec: number): boolean {
  if (!candidate.date) return false;
  const sec = Math.floor(candidate.date.getTime() / 1000);
  // id 시각이 도착보다 앞서므로 초 경계를 넘는 경우까지 두 초를 확인한다.
  return sec === wantSec || sec === wantSec + 1;
}

function mailboxLookupHint(mailbox: string): string {
  return mailbox.toUpperCase() === "INBOX"
    ? INBOX_SEARCH_HINT
    : `메일 웹 화면의 ${sanitizeCandidateText(mailbox)} 폴더에서 제목과 보낸사람으로 메일을 확인하세요.`;
}

function buildNoMatchError(mailId: string, mailbox: string): DoorayCliError {
  return new DoorayCliError(
    `메일을 찾을 수 없습니다: mail id ${mailId}, 사서함 ${sanitizeCandidateText(mailbox)}\n` +
      "메일이 다른 폴더로 이동되었거나 삭제되었을 수 있습니다.\n" +
      mailboxLookupHint(mailbox),
    EXIT_API_ERROR,
  );
}

function buildTooManyCandidatesError(
  mailId: string,
  mailbox: string,
  candidateCount: number,
): DoorayCliError {
  return new DoorayCliError(
    `사서함 ${sanitizeCandidateText(mailbox)}의 mail id ${mailId} 조회 범위에 메일이 ` +
      `${candidateCount}통이라 UID를 결정하지 않았습니다(상한 ${MAIL_ID_CANDIDATE_LIMIT}통).\n` +
      mailboxLookupHint(mailbox),
    EXIT_API_ERROR,
  );
}

function buildIncompleteLookupError(mailbox: string): DoorayCliError {
  return new DoorayCliError(
    `사서함 ${sanitizeCandidateText(mailbox)}의 도착 시각이나 조회 결과가 불완전해 UID를 결정할 수 없습니다. 다시 조회하세요.\n` +
      mailboxLookupHint(mailbox),
    EXIT_API_ERROR,
  );
}

function buildAmbiguousError(
  mailId: string,
  mailbox: string,
  candidates: MailIdCandidate[],
): DoorayCliError {
  const details = candidates.map(formatMailCandidate).join("\n");
  const safeMailbox = sanitizeCandidateText(mailbox);
  const guidance = mailbox.toUpperCase() === "INBOX"
    ? "받은 메일함(INBOX)의 후보 UID 하나를 골라 다시 조회하세요."
    : mailboxLookupHint(mailbox);
  return new DoorayCliError(
    `사서함 ${safeMailbox}에서 메일 id ${mailId}에 대응하는 메일이 여러 건입니다.\n${details}\n${guidance}`,
    EXIT_API_ERROR,
  );
}

/**
 * 연결된 사서함의 잠금을 가진 상태에서 호출한다.
 *
 * 시각이 겹치는 메일이 있다. 받은 메일함 3879통 중 33통(0.9%)이 앞뒤 메일과 1초 창에서 구분되지 않았다.
 * 후보가 여럿이면 임의로 고르지 않고 후보 목록을 보여 주고 멈춘다.
 */
export async function lookupUidByMailId(
  client: ImapFlow,
  mailId: string,
  mailbox: string,
  wantMs: number,
): Promise<number> {
  const wantSec = Math.floor(wantMs / 1000);
  const uids = await client.search(
    {
      since: new Date(wantMs - MAIL_ID_SEARCH_DAY_MARGIN_MS),
      before: new Date(wantMs + MAIL_ID_SEARCH_DAY_MARGIN_MS),
    },
    { uid: true },
  );
  if (!Array.isArray(uids) || uids.length === 0) {
    throw buildNoMatchError(mailId, mailbox);
  }
  if (uids.length > MAIL_ID_CANDIDATE_LIMIT) {
    throw buildTooManyCandidatesError(mailId, mailbox, uids.length);
  }

  const sortedUids = [...uids].sort((a: number, b: number) => a - b);
  const fetched: MailIdCandidate[] = [];
  for (let offset = 0; offset < sortedUids.length; offset += MAIL_ID_FETCH_BATCH) {
    fetched.push(
      ...(await fetchMailIdCandidates(
        client,
        sortedUids.slice(offset, offset + MAIL_ID_FETCH_BATCH),
        mailbox,
      )),
    );
  }
  const candidates = fetched.filter((candidate) => isCandidateMatch(candidate, wantSec));

  if (candidates.length === 1) {
    return candidates[0].uid;
  }

  if (candidates.length === 0) {
    throw buildNoMatchError(mailId, mailbox);
  }

  throw buildAmbiguousError(mailId, mailbox, candidates);
}
