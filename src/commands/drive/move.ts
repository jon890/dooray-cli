/** 같은 드라이브 안에서 이동하고, 명시한 경우 목적지 파일의 새 버전으로 합친다. */
import { Command } from "commander";
import { driveNotFound } from "@/api/drive/shared.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { findSameName, nameConflict } from "./name-conflict.js";
import { driveFile } from "./target.js";

export const driveMoveCommand = new Command("move")
  .description("파일이나 폴더를 같은 드라이브의 다른 폴더로 이동")
  .argument("<targetOrId>", "파일·폴더 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[fileId]", "대상을 지정할 때 이동할 파일·폴더 ID")
  .requiredOption("--to <id>", "목적지 폴더 ID")
  .option("--private", "개인 드라이브")
  .option("--new-version", "목적지에 같은 이름의 파일이 있으면 그 파일의 새 버전으로 합침")
  .addHelpText("after", "\n웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 가 필요합니다.\n--json 은 이동 결과를 출력합니다. 일반 이동은 {id, destinationFileId}, 새 버전 합치기는 {id, version} 입니다.")
  .action(async (first, second, opts) => {
    const { client, driveId, file } = await driveFile(second ?? first, { ...opts, target: second ? first : undefined });
    const destination = await client.getDriveFileMeta(opts.to, driveId);
    if (destination.type !== "folder") throw driveNotFound("목적지 폴더를 찾을 수 없습니다.");
    const matches = findSameName(await client.listDriveFiles(driveId, destination.id), file.name);
    const existing = matches[0];
    if (matches.some(({ id }) => id === file.id)) {
      throw new DoorayCliError("이동할 항목이 이미 목적지 폴더에 있습니다.", EXIT_PARAM_ERROR);
    }
    if (existing && (matches.length > 1 || existing.type === "folder" || file.type === "folder" || !opts.newVersion)) {
      throw nameConflict(matches, file.type === "file" ? "새 버전으로 합쳐서 옮기려면 --new-version 을 사용하세요." : null);
    }

    await client.moveDriveFile(driveId, file.id, destination.id);
    const output = driveMoveCommand.optsWithGlobals() as OutputOptions;
    const label = `${sanitizeForTerminal(file.name)} → ${sanitizeForTerminal(destination.name)}`;
    if (existing) {
      const merged = (await client.listDriveFiles(driveId, destination.id)).find(({ id }) => id === existing.id);
      if (merged?.version === undefined) {
        throw new DoorayCliError("파일을 옮겼지만 합쳐진 파일의 버전을 확인할 수 없습니다.", EXIT_API_ERROR);
      }
      if (output.json) printJson({ id: merged.id, version: merged.version });
      else if (output.quiet) printQuiet([merged.id]);
      else process.stdout.write(`새 버전으로 이동 완료: ${label} (ID: ${merged.id}, 버전 ${merged.version})\n`);
    } else if (output.json) printJson({ id: file.id, destinationFileId: destination.id });
    else if (output.quiet) printQuiet([file.id]);
    else process.stdout.write(`이동 완료: ${label}\n`);
  });
