const TASK_URL_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/task\/to\/(\d+)(?:[/?#].*)?$/;
// alt: /task/<projectId>/<postId> form (자체 호스팅 / 브라우저 주소창 복사)
// projectId 는 비캡처 — `parseDoorayTaskUrl` 시그니처가 string|null 단일 반환이라 사용 안 함.
// postId 가 캡처 1 이 되어 short form (`m1[1]`) 과 인덱스 일관.
const TASK_URL_ALT_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/task\/(?:\d+)\/(\d+)(?:[/?#].*)?$/;
// 브라우저 '프로젝트 업무 목록 → 업무 열기' URL — /project/tasks/<postId> (#83)
const TASK_PROJECT_TASKS_RE =
  /^https?:\/\/[\w.-]+\.dooray\.com\/project\/tasks\/(\d+)(?:[/?#].*)?$/;

const WIKI_URL_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/wiki\/(\d+)\/(\d+)(?:[/?#].*)?$/;
const DRIVE_URL_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/drive\/(\d+)(?:\/(\d+))?\/?(?:[?#].*)?$/;
// 공유받은 폴더 안으로 들어간 화면 주소. driveId 가 없어 프로젝트로 드라이브를 찾아야 한다.
const DRIVE_SHARED_URL_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/drive\/shared\/(\d+)\/(\d+)\/?(?:[?#].*)?$/;
// 공유 폴더 목록에서 연 화면 주소. 쿼리에 driveId 와 projectId 가 있다.
const DRIVE_SHARED_VIEW_URL_RE = /^https?:\/\/[\w.-]+\.dooray\.com\/drive\/shared\/views\/(\d+)\/?(?:\?([^#]*))?(?:#.*)?$/;
const MAIL_SYSTEM_URL_RE =
  /^https?:\/\/[\w.-]+\.dooray\.com\/mail\/systems\/([^/?#]+)\/(\d{15,})(?:[/?#].*)?$/;
const MAIL_URL_RE =
  /^https?:\/\/[\w.-]+\.dooray\.com\/mail(?:\/[^/?#]+)*\/(\d{15,})(?:[/?#].*)?$/;

export function parseDoorayTaskUrl(input: string): string | null {
  const m1 = TASK_URL_RE.exec(input);
  if (m1) return m1[1];
  const m2 = TASK_URL_ALT_RE.exec(input);
  if (m2) return m2[1];
  const m3 = TASK_PROJECT_TASKS_RE.exec(input);
  if (m3) return m3[1];
  return null;
}

export interface ParsedWikiPageUrl {
  wikiId: string;
  pageId: string;
}

export function parseDoorayWikiUrl(input: string): ParsedWikiPageUrl | null {
  const m = WIKI_URL_RE.exec(input);
  if (!m) return null;
  return { wikiId: m[1], pageId: m[2] };
}

export interface ParsedMailUrl {
  mailbox: string | null;
  mailId: string;
}

export function parseDoorayMailUrl(input: string): ParsedMailUrl | null {
  const systemsMatch = MAIL_SYSTEM_URL_RE.exec(input);
  if (systemsMatch) {
    return { mailbox: systemsMatch[1], mailId: systemsMatch[2] };
  }

  const mailMatch = MAIL_URL_RE.exec(input);
  if (mailMatch) {
    return { mailbox: null, mailId: mailMatch[1] };
  }

  return null;
}

export function isLikelyDoorayUrl(input: string): boolean {
  return /^https?:\/\//.test(input);
}

/**
 * 드라이브 화면 주소를 푼다. `driveId` 가 있으면 프로젝트를 거치지 않고 그 드라이브를 쓴다.
 * `shared` 는 공유받은 폴더 주소라는 표시다. 프로젝트 멤버가 아니면 프로젝트로 드라이브를 찾지 못한다.
 */
export type ParsedDriveUrl =
  | { projectId: string; folderId?: string; shared: boolean }
  | { driveId: string; folderId: string; projectId?: string; shared: true };

export function parseDoorayDriveUrl(input: string): ParsedDriveUrl | null {
  const match = DRIVE_URL_RE.exec(input);
  if (match) return { projectId: match[1], folderId: match[2], shared: false };
  const shared = DRIVE_SHARED_URL_RE.exec(input);
  if (shared) return { projectId: shared[1], folderId: shared[2], shared: true };
  const view = DRIVE_SHARED_VIEW_URL_RE.exec(input);
  if (view) {
    const query = new URLSearchParams(view[2] ?? "");
    const driveId = query.get("driveId");
    const projectId = query.get("projectId");
    const fileType = query.get("fileType");
    // 폴더가 아닌 파일 화면이거나 driveId 가 없으면 폴더를 가리킬 수 없다.
    if (!driveId || !/^\d+$/.test(driveId) || (fileType !== null && fileType !== "folder")) return null;
    const parsed: ParsedDriveUrl = { driveId, folderId: view[1], shared: true };
    if (projectId && /^\d+$/.test(projectId)) parsed.projectId = projectId;
    return parsed;
  }
  return null;
}
