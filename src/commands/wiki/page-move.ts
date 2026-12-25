import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import type { MoveWikiPageRequest } from "@/api/wiki/types.js";
import { resolveTargetWikiId } from "../../resolvers/wiki.js";
import {
  resolveWikiPageInput,
  WIKI_PAGE_ID_OPTION_DESC,
  WIKI_PAGE_PROJECT_OPTION_DESC,
} from "../../resolvers/wiki-page-input.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import type { OutputOptions } from "../../formatters/table.js";
import { printJson } from "../../formatters/table.js";
import { buildMoveBody } from "./page-move-request.js";

export interface MoveWikiPageOptions {
  id?: string;
  url?: string;
  project?: string;
  parent?: string;
  toWiki?: string;
  before?: string;
  first?: boolean;
  children?: boolean;
}

type ValidMoveWikiPageOptions = MoveWikiPageOptions & { parent: string };

export function validateMoveOptions(
  opts: MoveWikiPageOptions,
): asserts opts is ValidMoveWikiPageOptions {
  if (!opts.parent) {
    throw new DoorayCliError(
      "--parent 는 필수입니다. 이동 대상 부모 페이지 ID 를 지정하세요.",
      EXIT_PARAM_ERROR,
    );
  }
  if (opts.before && opts.first) {
    throw new DoorayCliError(
      "--before 와 --first 는 동시에 사용할 수 없습니다.",
      EXIT_PARAM_ERROR,
    );
  }
}

function emitMoveResult(
  globalOpts: OutputOptions,
  pageId: string,
  body: MoveWikiPageRequest,
): void {
  if (globalOpts.json) {
    printJson({ pageId, ...body, status: "moved" });
  } else if (globalOpts.quiet) {
    process.stdout.write(`${pageId}\n`);
  } else {
    process.stdout.write(
      `페이지(${pageId})가 부모 페이지(${body.targetParentPageId}) 아래로 이동되었습니다.\n`,
    );
    process.stdout.write(
      body.withChildren === false
        ? "하위 페이지는 함께 이동하지 않았습니다.\n"
        : "하위 페이지도 함께 이동했습니다.\n",
    );
    // beforePageId 가 없으면 정렬이 바뀌지 않았으므로 아무것도 알리지 않는다.
    // "0" 은 맨 앞을 뜻하는 공식 API 의 특수값이다.
    const orderMessage = describeOrderChange(body.beforePageId);
    if (orderMessage) process.stdout.write(orderMessage);
  }
}

export function describeOrderChange(beforePageId?: string): string | null {
  if (beforePageId == null) return null;
  if (beforePageId === "0") return "형제 중 맨 앞으로 정렬되었습니다.\n";
  return `형제 페이지(${beforePageId}) 바로 뒤로 정렬되었습니다.\n`;
}

/**
 * `wiki page edit --parent` 로 합치지 않고 별도 명령으로 둔다. 이동은 다른 endpoint 이고 실패 지점이 따로다.
 * `post edit --parent` 처럼 두 작업을 한 명령에 담으면 부분 실패 경고가 필요해진다.
 * 지우고 다시 만드는 대신 옮기면 첨부, 인라인 이미지, 댓글, 페이지 ID 가 남는다.
 * 삭제와 달리 같은 명령으로 되돌릴 수 있어 확인 절차를 두지 않고, 하위가 함께 움직였는지를 출력으로 알린다.
 * `--parent` 는 공식 스펙에서 필수라, 정렬만 바꾸는 사용을 열지 않는다.
 */
export const wikiPageMoveCommand = new Command("move")
  .description("위키 페이지 이동 (부모 변경, 정렬 변경, 위키 간 이동)")
  .argument("[arg1]", "프로젝트 코드, Dooray Wiki URL, 또는 (`--id`/`--url` 모드일 때) 미사용")
  .argument("[arg2]", "page-id (positional 2개 모드)")
  .option("--id <pageId>", WIKI_PAGE_ID_OPTION_DESC)
  .option("--url <url>", "Dooray Wiki URL")
  .option("--project <code>", WIKI_PAGE_PROJECT_OPTION_DESC)
  .option("--parent <page-id>", "이동 대상 부모 페이지 ID (필수)")
  .option("--to-wiki <project|wikiId>", "이동 대상 위키 (프로젝트 코드 또는 위키 ID)")
  .option("--before <page-id>", "이 페이지 바로 뒤에 위치")
  .option("--first", "형제 중 맨 앞으로 이동")
  .option("--no-children", "하위 페이지를 함께 옮기지 않는다 (기본은 함께 이동)")
  .action(async (arg1, arg2, opts: MoveWikiPageOptions) => {
    validateMoveOptions(opts);

    const globalOpts = wikiPageMoveCommand.optsWithGlobals() as OutputOptions;
    const config = await getConfigOrThrow();
    const client = createClient(config);

    const { wikiId, pageId } = await resolveWikiPageInput(client, {
      projectArg: arg1,
      pageIdArg: arg2,
      idOpt: opts.id,
      urlOpt: opts.url,
      project: opts.project,
    });

    const targetWikiId = opts.toWiki ? await resolveTargetWikiId(client, opts.toWiki) : undefined;
    const body = buildMoveBody(opts, targetWikiId);

    startSpinner("위키 페이지 이동 중...");
    try {
      await client.moveWikiPage(wikiId, pageId, body);
      stopSpinner(true, "위키 페이지 이동 완료");
      emitMoveResult(globalOpts, pageId, body);
    } catch (e) {
      stopSpinner(false);
      throw e;
    }
  });
