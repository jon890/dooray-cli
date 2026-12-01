/** 지정한 드라이브의 폴더 목록을 모든 페이지에서 읽어 출력한다. */
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { getConfigOrThrow } from "@/config/store.js";
import { printDriveFiles } from "@/formatters/drive.js";
import type { OutputOptions } from "@/formatters/table.js";
import { driveFolder } from "./target.js";

export const driveListCommand = new Command("list")
  .description("드라이브 폴더 안의 파일과 하위 폴더 목록 조회")
  .argument("[target]", "프로젝트 코드 또는 드라이브 링크")
  .option("--private", "개인 드라이브")
  .option("--folder <id>", "폴더 ID (기본: 최상위 폴더)")
  .action(async (target, opts) => {
    const config = await getConfigOrThrow();
    const client = createClient(config);
    const { driveId, folderId } = await driveFolder(client, { ...opts, target, web: config.authMode === "web" });
    const files = await client.listDriveFiles(driveId, folderId);
    printDriveFiles(files, driveListCommand.optsWithGlobals() as OutputOptions);
  });
