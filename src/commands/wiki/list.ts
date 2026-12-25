import { Command } from "commander";
import { getConfigOrThrow } from "../../config/store.js";
import { createClient } from "../../api/dooray-client.js";
import { formatWikiList } from "../../formatters/wiki.js";
import { fetchAllWikis, filterWikisByName } from "../../resolvers/wiki.js";
import { buildProjectCodeMap } from "../../resolvers/project.js";
import { startSpinner, stopSpinner } from "../../utils/spinner.js";
import type { OutputOptions } from "../../formatters/table.js";
import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";

/**
 * `wiki list --search` 는 위키를 이름으로 찾는 경로다.
 *
 * - `GET wiki/v1/wikis` 는 `page`·`size` 만 받아 이름 검색을 서버에 맡길 수 없다. 전체를 `size 100` 으로 순회해
 *   CLI 에서 거른다. 한 페이지 안에서만 거르면 찾으려고 페이지를 넘기던 문제가 남는다. 호출 수는 위키 수 / 100 이다.
 * - 대소문자를 구분하지 않는다. 대소문자를 잘못 가정해 놓치는 실패가 있었다. 검색 대상에 project 코드는 넣지 않는다.
 * - 위키 캐시는 읽지 않는다. 그 캐시는 home 페이지 ID 용(24시간)이고, 목록에는 방금 만든 위키가 보여야 한다.
 * - 표의 Project 열은 다음 명령(`wiki pages`, `wiki tree`)에 넣을 값이다. `--json` 에는 코드를 더하지 않는다.
 */
export const wikiListCommand = new Command("list")
  .description("위키 목록 조회")
  .option("--page <number>", "페이지 번호", "0")
  .option("--size <number>", "페이지 크기", "20")
  .option("--search <keyword>", "위키 이름 부분 일치 검색 (대소문자 무시)")
  .action(async (opts) => {
    const globalOpts = wikiListCommand.optsWithGlobals() as OutputOptions;
    const config = await getConfigOrThrow();
    const client = createClient(config);

    // project 조회 실패 시 빈 Map fallback — 위키 목록 자체는 그대로 낸다.
    // Project 열은 코드를 찾지 못하면 project id 를 그대로 낸다.
    const projectCodeMapPromise = buildProjectCodeMap(client).catch(
      () => new Map<string, string>(),
    );

    // 빈 문자열을 검색 분기로 들이지 않는다. filterWikisByName 이 빈 키워드에 입력을
    // 그대로 돌려주므로, 무거운 전체 순회를 돌고 전체 목록을 내는 결과가 된다.
    if (opts.search != null && opts.search.trim() === "") {
      throw new DoorayCliError(
        "--search 에 빈 값을 줄 수 없습니다. 찾을 이름의 일부를 입력하세요.",
        EXIT_PARAM_ERROR,
      );
    }

    let wikis;
    if (opts.search) {
      const pageGivenExplicitly = wikiListCommand.getOptionValueSource("page") === "cli";
      const sizeGivenExplicitly = wikiListCommand.getOptionValueSource("size") === "cli";
      if (pageGivenExplicitly || sizeGivenExplicitly) {
        process.stderr.write(
          "--search 는 전체 목록에서 찾으므로 --page 와 --size 를 무시합니다.\n",
        );
      }

      startSpinner("위키 목록 전체 조회 중...");
      const all = await fetchAllWikis(client);
      stopSpinner(true, "위키 목록 조회 완료");

      wikis = filterWikisByName(all, opts.search);
      if (wikis.length === 0) {
        process.stderr.write(
          `"${opts.search}" 와 이름이 부분 일치하는 위키가 없습니다. 대소문자는 구분하지 않았습니다.\n`,
        );
      }
    } else {
      startSpinner("위키 목록 조회 중...");
      const res = await client.getWikis({
        page: Number(opts.page),
        size: Number(opts.size),
      });
      stopSpinner(true, "위키 목록 조회 완료");
      wikis = res.result;
    }

    const projectCodeMap = await projectCodeMapPromise;
    formatWikiList(wikis, globalOpts, projectCodeMap);
  });
