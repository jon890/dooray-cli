/** 드라이브 파일 또는 폴더 ZIP을 지정한 로컬 경로에 저장한다. */
import { Command } from "commander";
import { createClient } from "@/api/dooray-client.js";
import { getConfigOrThrow } from "@/config/store.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { fallbackFileName, parseContentDispositionFileName } from "@/utils/content-disposition.js";
import { checkOutputFile, saveDownload } from "@/utils/download-target.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { driveTarget } from "./target.js";

export const driveDownloadCommand = new Command("download")
  .description("드라이브 파일 또는 폴더 ZIP 다운로드")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[fileId]", "대상을 지정할 때 다운로드할 파일·폴더 ID")
  .option("--private", "개인 드라이브")
  .option("-o, --output <dir>", "저장 디렉토리", ".")
  .option("--output-file <path>", "저장할 파일 경로 (지정하면 --output 은 무시)")
  .addHelpText("after", "\n웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 가 필요합니다.")
  .action(async (first, second, opts) => {
    const target = second ? first : undefined;
    const fileId = second ?? first;
    const outputTarget = { command: driveDownloadCommand, dirKey: "output", dirFlag: "--output", outputFile: opts.outputFile };
    await checkOutputFile(outputTarget);
    const config = await getConfigOrThrow();
    const web = config.authMode === "web";
    if (web && !target && !opts.private) {
      throw new DoorayCliError("웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 로 드라이브를 지정하세요.", EXIT_PARAM_ERROR);
    }
    const client = createClient(config);
    const specified = target || opts.private ? (await driveTarget(client, { ...opts, target, web })).driveId : undefined;
    const file = await client.getDriveFileMeta(fileId, specified);
    const driveId = specified ?? file.driveId;
    if (!driveId) {
      throw new DoorayCliError("파일 정보에 드라이브 ID가 없습니다. 프로젝트 코드, 드라이브 링크 또는 --private 를 지정하세요.", EXIT_API_ERROR);
    }
    const response = await client.downloadDriveFile(driveId, fileId);
    const disposition = response.headers.get("content-disposition");
    const metaName = file.type === "folder" ? `${file.name}.zip` : file.name;
    const fileName = parseContentDispositionFileName(disposition) ?? fallbackFileName(fileId, metaName, disposition);
    const path = await saveDownload(
      { ...outputTarget, dirValue: opts.output, fileName },
      new Uint8Array(await response.arrayBuffer()),
    );
    const output = driveDownloadCommand.optsWithGlobals() as OutputOptions;
    if (output.json) printJson({ path, file });
    else if (output.quiet) printQuiet([path]);
    else process.stdout.write(`저장 완료: ${path}\n`);
  });
