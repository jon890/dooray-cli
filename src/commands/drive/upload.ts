/** 로컬 파일을 새로 올리거나 명시적으로 기존 파일의 새 버전을 올린다. */
import { basename } from "node:path";
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { DriveDuplicateError } from "@/api/drive/shared.js";
import { getConfigOrThrow } from "@/config/store.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { findSameName, nameConflict } from "./name-conflict.js";
import { driveFolder } from "./target.js";

export const driveUploadCommand = new Command("upload")
  .description("드라이브 폴더에 로컬 파일 업로드")
  .argument("[targetOrPath]", "프로젝트 코드, 드라이브 링크 또는 파일 경로")
  .argument("[path]", "업로드할 파일 경로")
  .option("--file <path>", "업로드할 파일 경로 (위치 인자 대신)")
  .option("--private", "개인 드라이브")
  .option("--folder <id>", "폴더 ID (기본: 최상위 폴더)")
  .option("--new-version", "같은 이름의 파일이 있으면 그 파일의 새 버전으로 업로드")
  .action(async (first, second, opts) => {
    if (opts.file && second) {
      throw new DoorayCliError("파일 경로는 위치 인자 또는 --file 중 한 곳에만 지정하세요.", EXIT_PARAM_ERROR);
    }
    const filePath = opts.file ?? second ?? first;
    if (!filePath) throw new DoorayCliError("업로드할 파일 경로를 지정하세요.", EXIT_PARAM_ERROR);
    const target = opts.file || second ? first : undefined;
    const config = await getConfigOrThrow();
    const client = createClient(config);
    const { driveId, folderId } = await driveFolder(client, { ...opts, target, web: config.authMode === "web" });

    const name = basename(filePath);
    const readMatches = async () => findSameName(await client.listDriveFiles(driveId, folderId), name);
    const matches = await readMatches();
    const existing = matches[0];
    if (existing && (matches.length > 1 || existing.type === "folder" || !opts.newVersion)) {
      throw nameConflict(matches);
    }
    const result = await (existing
      ? client.uploadDriveFileVersion(driveId, existing.id, filePath)
      : client.uploadDriveFile(driveId, folderId, filePath)
    ).catch(async (error: unknown) => {
      if (!(error instanceof DriveDuplicateError)) throw error;
      const conflicts = await readMatches().catch(() => []);
      if (conflicts.length) throw nameConflict(conflicts);
      throw error;
    });

    const output = driveUploadCommand.optsWithGlobals() as OutputOptions;
    if (output.json) printJson(result);
    else if (output.quiet) printQuiet([result.id]);
    else if (existing) process.stdout.write(`새 버전 업로드 완료: ${sanitizeForTerminal(name)} (ID: ${result.id}, 버전 ${result.version})\n`);
    else process.stdout.write(`파일 업로드 완료: ${sanitizeForTerminal(name)} (ID: ${result.id})\n`);
  });
