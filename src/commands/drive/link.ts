/**
 * `drive link create|list|delete` — 드라이브 파일의 공유 링크를 만들고, 보고, 지운다.
 * API 키 방식은 공식 shared-links 경로, 웹 방식은 같은 꼴의 웹 경로를 부르고 `--json` 은 두 방식 모두 공개 API 모양이다.
 */
import { Command } from "commander";
import { DriveForbiddenError } from "@/api/drive/shared.js";
import { printDriveSharedLink, printDriveSharedLinks } from "@/formatters/drive.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { authorizeDeletion, promptDeletion } from "@/utils/delete-confirmation.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { DEFAULT_LINK_EXPIRE, parseLinkExpire, parseLinkScope } from "./link-options.js";
import { driveFile } from "./target.js";

const FORBIDDEN_HINT = "공유 링크는 프로젝트 관리자와 파일 생성자만 만들고 지울 수 있습니다.";
const TARGET_HELP = "웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 가 필요합니다. API 키 방식은 파일 ID 만으로 됩니다.";

/** 권한 거절에 공유 링크 권한 안내를 붙인다. 종료 코드는 그대로 2 다. */
async function withLinkHint<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof DriveForbiddenError) throw new DriveForbiddenError(error.detail, FORBIDDEN_HINT);
    throw error;
  }
}

/** `[target] <fileId>` 꼴의 두 인자를 푼다. 인자가 둘이면 첫 인자가 드라이브 지정이다. */
function fileArgs(first: string, second: string | undefined) {
  return second ? { target: first, fileId: second } : { target: undefined, fileId: first };
}

const linkCreateCommand = new Command("create")
  .description("파일의 공유 링크를 만든다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[fileId]", "대상을 지정할 때 파일 ID")
  .option("--private", "개인 드라이브")
  .option("--scope <범위>", "member(손님 제외 조직 멤버), guest(손님 포함), external(외부 포함)", "member")
  .option("--expire <기간|날짜>", "7d 같은 일 단위 기간 또는 YYYY-MM-DD(그날 23:59:59 만료)", DEFAULT_LINK_EXPIRE)
  .addHelpText("after", [
    "",
    TARGET_HELP,
    "external 은 링크를 아는 누구나 받을 수 있습니다.",
    "공유 링크는 프로젝트 관리자와 파일 생성자만 만들 수 있습니다.",
    "--json 은 만든 링크의 공개 API 조회 모양, --quiet 은 링크 주소를 냅니다.",
    "",
    "예:",
    "  dooray drive link create <fileId>",
    "  dooray drive link create <project> <fileId> --scope guest --expire 2026-12-31",
  ].join("\n"))
  .action(async (first: string, second: string | undefined, opts: { private?: boolean; scope: string; expire: string }) => {
    const scope = parseLinkScope(opts.scope);
    const expiredAt = parseLinkExpire(opts.expire, new Date());
    const { target, fileId } = fileArgs(first, second);
    const link = await withLinkHint(async () => {
      const { client, driveId } = await driveFile(fileId, { private: opts.private, target });
      return client.createDriveSharedLink(driveId, fileId, { scope, expiredAt });
    });
    printDriveSharedLink(link, linkCreateCommand.optsWithGlobals() as OutputOptions);
  });

const linkListCommand = new Command("list")
  .description("파일의 공유 링크 목록을 본다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("[fileId]", "대상을 지정할 때 파일 ID")
  .option("--private", "개인 드라이브")
  .option("--expired", "유효한 링크 대신 만료된 링크만 보기")
  .addHelpText("after", [
    "",
    TARGET_HELP,
    "프로젝트 관리자는 파일의 모든 링크를, 그 밖의 사용자는 자기가 만든 링크만 봅니다.",
    "--json 은 공개 API 목록 모양, --quiet 은 링크 ID 를 한 줄씩 냅니다.",
  ].join("\n"))
  .action(async (first: string, second: string | undefined, opts: { private?: boolean; expired?: boolean }) => {
    const { target, fileId } = fileArgs(first, second);
    const links = await withLinkHint(async () => {
      const { client, driveId } = await driveFile(fileId, { private: opts.private, target });
      return client.listDriveSharedLinks(driveId, fileId, !opts.expired);
    });
    printDriveSharedLinks(links, linkListCommand.optsWithGlobals() as OutputOptions, !!opts.expired);
  });

const linkDeleteCommand = new Command("delete")
  .description("파일의 공유 링크를 지운다. 지운 링크는 되살릴 수 없다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크")
  .argument("<fileIdOrLinkId>", "대상을 지정하면 파일 ID, 아니면 링크 ID")
  .argument("[linkId]", "대상을 지정할 때 링크 ID")
  .option("--private", "개인 드라이브")
  .option("-y, --yes", "삭제 확인 생략")
  .addHelpText("after", [
    "",
    TARGET_HELP,
    "--json 은 {id, deleted} 를 냅니다.",
    "",
    "예:",
    "  dooray drive link delete <fileId> <linkId>",
    "  dooray drive link delete <project> <fileId> <linkId> -y",
  ].join("\n"))
  .action(async (first: string, second: string, third: string | undefined, opts: { private?: boolean; yes?: boolean }) => {
    const { target, fileId } = third ? { target: first, fileId: second } : { target: undefined, fileId: first };
    const linkId = third ?? second;
    // 확인을 먼저 받는다. non-TTY 에서 -y 가 없으면 설정을 읽기 전에 종료 코드 3 이다(ADR-036).
    const confirmed = await authorizeDeletion(!!opts.yes, !!process.stdin.isTTY,
      () => promptDeletion(`공유 링크 ${sanitizeForTerminal(linkId)} 를 지울까요? 지운 링크는 되살릴 수 없습니다.`));
    if (!confirmed) {
      process.stderr.write("취소되었습니다.\n");
      return;
    }
    await withLinkHint(async () => {
      const { client, driveId } = await driveFile(fileId, { private: opts.private, target });
      await client.deleteDriveSharedLink(driveId, fileId, linkId);
    });
    const output = linkDeleteCommand.optsWithGlobals() as OutputOptions;
    if (output.json) printJson({ id: linkId, deleted: true });
    else if (output.quiet) printQuiet([linkId]);
    else process.stdout.write(`공유 링크 삭제: ${sanitizeForTerminal(linkId)}\n`);
  });

export const driveLinkCommand = new Command("link")
  .description("파일의 공유 링크 생성, 목록, 삭제")
  .addCommand(linkCreateCommand)
  .addCommand(linkListCommand)
  .addCommand(linkDeleteCommand);
