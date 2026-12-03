/** 상위 폴더의 기존 이름을 확인하고 새 하위 폴더를 만든다. */
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { DriveDuplicateError } from "@/api/drive/shared.js";
import { getConfigOrThrow } from "@/config/store.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { findSameName, nameConflict } from "./name-conflict.js";
import { driveFolder } from "./target.js";

export const driveMkdirCommand = new Command("mkdir")
  .description("드라이브에 폴더 생성")
  .argument("<targetOrName>", "폴더 이름, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[name]", "대상을 지정할 때 생성할 폴더 이름")
  .option("--private", "개인 드라이브")
  .option("--folder <id>", "상위 폴더 ID (기본: 최상위 폴더)")
  .action(async (first, second, opts) => {
    const name = second ?? first;
    const config = await getConfigOrThrow();
    const client = createClient(config);
    const { driveId, folderId } = await driveFolder(client, {
      ...opts, target: second !== undefined ? first : undefined, web: config.authMode === "web",
    });
    const readMatches = async () => findSameName(await client.listDriveFiles(driveId, folderId), name);
    const matches = await readMatches();
    if (matches.length) throw nameConflict(matches, null);
    const result = await client.createDriveFolder(driveId, folderId, name).catch(async (error: unknown) => {
      if (!(error instanceof DriveDuplicateError)) throw error;
      const conflicts = await readMatches().catch(() => []);
      if (conflicts.length) throw nameConflict(conflicts, null);
      throw error;
    });
    const output = driveMkdirCommand.optsWithGlobals() as OutputOptions;
    if (output.json) printJson(result);
    else if (output.quiet) printQuiet([result.id]);
    else process.stdout.write(`폴더 생성 완료: ${sanitizeForTerminal(name)} (ID: ${result.id})\n`);
  });
