/** 드라이브의 파일과 하위 폴더를 표, 공개 API 모양의 JSON 또는 ID로 출력한다. */
import type { DriveFile } from "@/api/drive/types.js";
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
