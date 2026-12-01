/** 삭제 확인을 거쳐 휴지통으로 보내거나 영구 삭제한다. */
import { Command } from "commander";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { authorizeDeletion, promptDeletion } from "@/utils/delete-confirmation.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { driveFile } from "./target.js";

export const driveDeleteCommand = new Command("delete")
  .description("파일이나 폴더를 휴지통으로 이동")
  .argument("<targetOrId>", "파일·폴더 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[fileId]", "대상을 지정할 때 삭제할 파일·폴더 ID")
  .option("--private", "개인 드라이브")
  .option("--permanent", "휴지통으로 보낸 뒤 영구 삭제")
  .option("-y, --yes", "삭제 확인 생략")
  .addHelpText("after", "\n웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 가 필요합니다.\n--json 은 삭제 결과 {id, trashed, permanent} 를 출력합니다.")
  .action(async (first, second, opts) => {
    const permanent = !!opts.permanent;
    const load = async () => {
      const context = await driveFile(second ?? first, { ...opts, target: second ? first : undefined }, permanent);
      const { client, driveId, file } = context;
      const children = file.type === "folder" ? await client.countDriveChildren(driveId, file.id) : undefined;
      return { ...context, children };
    };
    let context: Awaited<ReturnType<typeof load>> | undefined;
    const confirmed = await authorizeDeletion(!!opts.yes, !!process.stdin.isTTY, async () => {
      context = await load();
      const name = sanitizeForTerminal(context.file.name);
      const target = context.children === undefined ? `파일 '${name}'` : `'${name}' 폴더와 그 안의 모든 항목(바로 아래 ${context.children}개)`;
      const action = permanent ? "영구 삭제할까요?" : "휴지통으로 옮길까요?";
      return promptDeletion(`${target} — ${action}`);
    });
    if (!confirmed) {
      process.stderr.write("취소되었습니다.\n");
      return;
    }

    const { client, driveId, file } = context ?? await load();
    const name = sanitizeForTerminal(file.name);
    const moveToTrash = !permanent || file.parentFile?.path !== "trash";
    if (moveToTrash) await client.moveDriveFile(driveId, file.id, "trash");
    if (permanent) {
      try {
        await client.deleteDriveFile(driveId, file.id);
      } catch (error) {
        if (!moveToTrash) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        const code = error instanceof DoorayCliError ? error.exitCode : EXIT_API_ERROR;
        throw new DoorayCliError(`휴지통으로 옮겼고 영구 삭제는 실패했습니다: ${detail}`, code, { cause: error });
      }
    }

    const output = driveDeleteCommand.optsWithGlobals() as OutputOptions;
    if (output.json) printJson({ id: file.id, trashed: !permanent, permanent });
    else if (output.quiet) printQuiet([file.id]);
    else process.stdout.write(`${permanent ? "영구 삭제" : "휴지통으로 옮김"}: ${name}\n`);
  });
