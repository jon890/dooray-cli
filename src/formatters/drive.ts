/** 드라이브의 파일과 하위 폴더를 표, 공개 API 모양의 JSON 또는 ID로 출력한다. */
import type { DriveFile, DriveFileShares, DriveShareEntry } from "@/api/drive/types.js";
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
