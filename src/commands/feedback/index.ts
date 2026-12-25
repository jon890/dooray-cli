import { Command } from "commander";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile, unlink, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { input, editor, confirm } from "@inquirer/prompts";
import {
  collectMeta,
  buildIssueBody,
  buildLastRunBlock,
} from "./meta.js";
import { readLastRun } from "@/cache/last-run.js";
import { CLI_VERSION } from "@/version.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

// issue 생성은 `gh` CLI 에 맡긴다. 토큰 보관·권한 범위 관리를 이 CLI 가 떠안지 않는다.
// 자동으로 붙이는 메타는 실행 환경(Node·OS·CLI 버전)뿐이고 설정 객체를 읽지 않는다. 대상이 공개 저장소라
// `apiKey`, IMAP 비밀번호는 물론 `baseUrl` 도 넣지 않는다. 호스트 접미사만으로 회사가 식별된다.
const execFileAsync = promisify(execFile);
const TARGET_REPO = "jon890/dooray-cli";

async function ensureGhInstalled(): Promise<void> {
  try {
    await execFileAsync("gh", ["--version"]);
  } catch {
    throw new DoorayCliError(
      "gh CLI가 설치되어 있지 않습니다.\n" +
        "  설치: brew install gh  (또는 https://cli.github.com)\n" +
        "  설치 후: gh auth login",
      EXIT_PARAM_ERROR,
    );
  }
}

async function readBody(opts: {
  body?: string;
  bodyFile?: string;
}): Promise<string | undefined> {
  if (opts.body) return opts.body;
  if (opts.bodyFile) return await readFile(opts.bodyFile, "utf-8");
  return undefined;
}

export const feedbackCommand = new Command("feedback")
  .description("dooray-cli에 대한 GitHub issue 등록 (gh CLI 위임)")
  .option("--title <text>", "이슈 제목 (없으면 인터랙티브)")
  .option("--body <text>", "이슈 본문")
  .option("--body-file <path>", "본문 파일 경로")
  .option(
    "--label <name>",
    "라벨 (반복 가능)",
    (value: string, prev: string[]) => [...prev, value],
    [] as string[],
  )
  .option("--last", "직전 실행한 dooray 명령의 argv + 에러를 본문 상단에 자동 첨부")
  .option("--dry-run", "gh 호출 없이 본문만 미리보기")
  .option("-y, --yes", "등록 전 확인 생략 (--last 를 non-TTY 에서 쓸 때 필요)")
  .action(async (opts) => {
    let title: string | undefined = opts.title;
    let userBody = await readBody(opts);
    let labels: string[] = [...(opts.label as string[])];

    if (opts.last) {
      const last = await readLastRun();
      if (!last) {
        throw new DoorayCliError(
          "기록된 직전 실행이 없습니다. config.json에 trackLastRun: true 설정 후 dooray 명령 실행 시 자동 기록됩니다.\n  설정: dooray config set track-last-run true",
          EXIT_PARAM_ERROR,
        );
      }
      const lastBlock = buildLastRunBlock(last);
      if (userBody == null) {
        userBody = await editor({
          message: "본문 작성 ($EDITOR가 열림)",
          default: lastBlock + "\n\n",
        });
      } else {
        userBody = lastBlock + "\n\n" + userBody;
      }
    }

    if (!title) {
      title = await input({ message: "이슈 제목" });
    }
    if (!title || !title.trim()) {
      throw new DoorayCliError("제목이 필요합니다.", EXIT_PARAM_ERROR);
    }
    if (labels.length === 0 && !opts.title && !opts.body && !opts.bodyFile) {
      const labelInput = await input({
        message: "라벨 (콤마로 여러 개, 비우면 없음)",
        default: "",
      });
      labels = labelInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (userBody == null) {
      userBody = await editor({
        message: "본문 작성 ($EDITOR가 열림)",
        default: "",
      });
    }
    if (!userBody.trim()) {
      throw new DoorayCliError("본문이 비어있습니다.", EXIT_PARAM_ERROR);
    }

    const meta = collectMeta(CLI_VERSION);
    const issueBody = buildIssueBody(userBody, meta);

    if (opts.dryRun) {
      process.stdout.write("--- DRY RUN ---\n");
      process.stdout.write(`Repo: ${TARGET_REPO}\n`);
      process.stdout.write(`Title: ${title}\n`);
      process.stdout.write(
        `Labels: ${labels.length > 0 ? labels.join(", ") : "(없음)"}\n`,
      );
      process.stdout.write("Body:\n");
      process.stdout.write(issueBody);
      process.stdout.write("--- END ---\n");
      return;
    }

    const isInteractive = !opts.title;
    // --last 는 직전 실행의 argv 와 오류 메시지를 공개 이슈에 싣는다.
    // 마스킹이 놓친 값이 있을 수 있어 --title 을 줘도 미리보기를 보여 주고 확인을 받는다.
    if (isInteractive || opts.last) {
      process.stderr.write("\n--- 미리보기 ---\n");
      process.stderr.write(`Repo: ${TARGET_REPO}\n`);
      process.stderr.write(`Title: ${title}\n`);
      process.stderr.write(
        `Labels: ${labels.length > 0 ? labels.join(", ") : "(없음)"}\n`,
      );
      process.stderr.write("Body:\n");
      process.stderr.write(issueBody);
      process.stderr.write("--- 끝 ---\n\n");
    }
    if (opts.last && !opts.yes && !process.stdin.isTTY) {
      throw new DoorayCliError(
        "--last 로 직전 실행 기록을 첨부하면 공개 GitHub 이슈에 올라갑니다. " +
          "non-TTY 환경에서는 확인할 수 없으므로 위 미리보기를 확인한 뒤 --yes(-y) 로 다시 실행하세요.",
        EXIT_PARAM_ERROR,
      );
    }
    if ((isInteractive || opts.last) && !opts.yes) {
      const ok = await confirm({
        message: "이 내용으로 등록할까요?",
        // 직전 실행 기록은 공개 이슈에 올라가면 되돌리기 어려워 기본값을 아니오로 둔다.
        default: !opts.last,
      });
      if (!ok) {
        process.stderr.write("취소되었습니다.\n");
        return;
      }
    }

    await ensureGhInstalled();
    const bodyFile = join(tmpdir(), `dooray-feedback-${randomUUID()}.md`);
    await writeFile(bodyFile, issueBody);
    try {
      const args = [
        "issue",
        "create",
        "--repo",
        TARGET_REPO,
        "--title",
        title,
        "--body-file",
        bodyFile,
      ];
      for (const l of labels) {
        args.push("--label", l);
      }
      const { stdout } = await execFileAsync("gh", args);
      process.stdout.write(stdout);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DoorayCliError(
        `GitHub issue 생성 실패:\n${msg}\n\n` +
          `gh 인증 안 되어 있으면: gh auth login`,
        EXIT_PARAM_ERROR,
      );
    } finally {
      await unlink(bodyFile).catch(() => {});
    }
  });
