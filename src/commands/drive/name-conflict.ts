/** 이름을 NFC와 소문자로 맞춰 같은 폴더 안의 파일·폴더 충돌을 확인한다. */
import type { DriveFile } from "@/api/drive/types.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

export function findSameName(files: DriveFile[], name: string): DriveFile[] {
  const comparable = (value: string) => value.normalize("NFC").toLocaleLowerCase("und");
  const wanted = comparable(name);
  return files.filter((file) => comparable(file.name) === wanted);
}

export function nameConflict(matches: DriveFile[], versionHint: string | null = "새 버전으로 올리려면 --new-version 을 사용하세요."): DoorayCliError {
  if (matches.length > 1) {
    return new DoorayCliError(`같은 이름의 항목이 여럿입니다: ${matches.map(({ id }) => id).join(", ")}`, EXIT_PARAM_ERROR);
  }
  const match = matches[0]!;
  const message = match.type === "folder"
    ? `같은 이름의 폴더가 있습니다 (ID: ${match.id}).`
    : `같은 이름의 파일이 있습니다 (ID: ${match.id}).${versionHint ? ` ${versionHint}` : ""}`;
  return new DoorayCliError(message, EXIT_PARAM_ERROR);
}
