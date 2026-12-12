/** 드라이브의 파일과 하위 폴더를 표, 공개 API 모양의 JSON 또는 ID로 출력한다. */
import type { DriveFile, DriveFileShares, DriveShareEntry, DriveSharedLink } from "@/api/drive/types.js";
import { formatSize } from "@/utils/format-size.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { formatSentAt } from "./datetime.js";
import { printJson, printQuiet, printTable, type OutputOptions } from "./table.js";

export function printDriveFiles(files: DriveFile[], opts: OutputOptions): void {
  if (opts.json) {
    printJson(files);
  } else if (opts.quiet) {
    if (files.length) printQuiet(files.map(({ id }) => id));
  } else if (files.length === 0) {
    process.stdout.write("폴더가 비어 있습니다.\n");
  } else {
    printTable(["종류", "이름", "크기", "수정 시각", "ID"], files.map((file) => [
      file.type === "folder" ? "폴더" : "파일",
      sanitizeForTerminal(file.name),
      file.size == null ? "-" : formatSize(file.size),
      file.updatedAt ? formatSentAt(file.updatedAt) : "-",
      file.id,
    ]));
  }
}

function shareRow(role: string, entry: DriveShareEntry, members: DriveFileShares["members"]): string[] {
  const id = entry.member?.organizationMemberId;
  if (entry.type !== undefined && entry.type !== "member") return [role, sanitizeForTerminal(`(${entry.type})`), "", id ?? ""];
  const member = id ? members[id] : undefined;
  // 이름을 찾지 못한 대상(퇴사자 등)은 id 만 보인다(스펙 DECISION24).
  return [role, sanitizeForTerminal(member?.name ?? ""), sanitizeForTerminal(member?.email ?? ""), id ?? ""];
}

/** 사람별 공유 상태. `--json` 은 웹 응답의 `{to, cc}` 그대로, `--quiet` 은 멤버 id 다. */
export function printDriveShares(shares: DriveFileShares, opts: OutputOptions): void {
  const { to, cc } = shares.users;
  if (opts.json) {
    printJson(shares.users);
  } else if (opts.quiet) {
    const ids = [...to, ...cc].map((e) => (e.type === undefined || e.type === "member" ? e.member?.organizationMemberId : undefined)).filter((id): id is string => !!id);
    if (ids.length) printQuiet(ids);
  } else if (to.length + cc.length === 0) {
    process.stdout.write("이 파일을 공유받은 사람이 없습니다.\n");
  } else {
    process.stdout.write(`전체 ${to.length + cc.length}명(편집 ${to.length}, 보기 ${cc.length})\n`);
    printTable(["권한", "이름", "이메일", "ID"], [
      ...to.map((e) => shareRow("편집", e, shares.members)),
      ...cc.map((e) => shareRow("보기", e, shares.members)),
    ]);
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 링크 시각을 로컬 `YYYY-MM-DD HH:mm` 으로 보인다. 읽지 못하면 받은 값 그대로다. */
function linkTime(value?: string | null): string {
  if (!value) return "-";
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return value;
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/** 만든 공유 링크 하나. `--json` 은 공개 API 조회 모양, `--quiet` 은 링크 주소다. */
export function printDriveSharedLink(link: DriveSharedLink, opts: OutputOptions): void {
  if (opts.json) {
    printJson(link);
  } else if (opts.quiet) {
    printQuiet([link.sharedLink]);
  } else {
    process.stdout.write([
      `공유 링크: ${sanitizeForTerminal(link.sharedLink)}`,
      `범위: ${sanitizeForTerminal(link.scope)}`,
      `만료: ${sanitizeForTerminal(linkTime(link.expiredAt))}`,
      `ID: ${link.id}`,
    ].join("\n") + "\n");
  }
}

/** 공유 링크 목록. `--json` 은 공개 API 목록 모양, `--quiet` 은 링크 id 다. */
export function printDriveSharedLinks(links: DriveSharedLink[], opts: OutputOptions, expired: boolean): void {
  if (opts.json) {
    printJson(links);
  } else if (opts.quiet) {
    if (links.length) printQuiet(links.map(({ id }) => id));
  } else if (links.length === 0) {
    process.stdout.write(expired ? "만료된 공유 링크가 없습니다.\n" : "유효한 공유 링크가 없습니다.\n");
  } else {
    printTable(["ID", "주소", "범위", "만료 시각"], links.map((link) => [
      link.id,
      sanitizeForTerminal(link.sharedLink),
      sanitizeForTerminal(link.scope),
      sanitizeForTerminal(linkTime(link.expiredAt)),
    ]));
  }
}
