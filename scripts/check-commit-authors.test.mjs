import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const scriptPath = resolve("scripts/check-commit-authors.mjs");
const OK = { name: "honggildong", email: "user@example.com" };
// 허용 목록은 정확히 일치해야 하므로 하위 도메인은 목록 밖이다.
const FOREIGN_EMAIL = "secretuser@other.example.com";

// 개발자의 git 설정(서명, hook)이 테스트에 섞이지 않게 한다.
const baseEnv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

let root;
let base;

function git(args, { author = OK, committer = OK } = {}) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...baseEnv,
      GIT_AUTHOR_NAME: author.name,
      GIT_AUTHOR_EMAIL: author.email,
      GIT_COMMITTER_NAME: committer.name,
      GIT_COMMITTER_EMAIL: committer.email,
    },
  }).trim();
}

function commit(message = "변경", options) {
  git(["commit", "--allow-empty", "-m", message], options);
  return git(["rev-parse", "HEAD"]);
}

function check(args, cwd = root) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], { cwd, encoding: "utf8", env: baseEnv });
  return { status: result.status, output: result.stdout + result.stderr };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "dooray-check-commit-authors-"));
  git(["init", "-b", "main"]);
  base = commit("기준");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("check-commit-authors", () => {
  it("허용 도메인의 작성자, GitHub noreply, 도구 주소는 통과한다", () => {
    const head = commit("변경\n\nCo-Authored-By: Claude <noreply@anthropic.com>", {
      author: { name: "honggildong", email: "1+honggildong@users.noreply.github.com" },
      committer: { name: "GitHub", email: "noreply@github.com" },
    });
    const result = check([base, head]);
    expect(result.status).toBe(0);
    expect(result.output).toContain("커밋 1개");
  });

  it.each([
    ["작성자", { author: { name: "honggildong", email: FOREIGN_EMAIL } }],
    ["커미터", { committer: { name: "honggildong", email: FOREIGN_EMAIL } }],
  ])("%s 메일이 목록 밖 도메인이면 막고 값은 출력하지 않는다", (field, options) => {
    const head = commit("변경", options);
    const result = check([base, head]);
    expect(result.status).toBe(1);
    expect(result.output).toContain(`${head.slice(0, 10)}: ${field} 메일`);
    expect(result.output).not.toContain("secretuser");
    expect(result.output).not.toContain("other.example.com");
  });

  it("이름에 소속이 붙으면 막고 이름은 출력하지 않는다", () => {
    const head = commit("변경", { author: { name: "가상이름/가상팀/가상회사", email: OK.email } });
    const result = check([base, head]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("작성자 이름");
    expect(result.output).not.toMatch(/가상이름|가상팀|가상회사/);
    expect(result.output).toContain("--force-with-lease");
  });

  it("공동 작성자 줄의 목록 밖 메일과 소속 이름을 막고 값은 출력하지 않는다", () => {
    const head = commit(`변경\n\nco-authored-by: 가상이름/가상팀 <${FOREIGN_EMAIL}>`);
    const result = check([base, head]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("Co-Authored-By 이름");
    expect(result.output).toContain("Co-Authored-By 메일");
    expect(result.output).not.toMatch(/가상이름|가상팀|secretuser|other\.example/);
  });

  it("머지 커밋의 작성자도 검사한다", () => {
    git(["checkout", "-b", "topic"]);
    commit("가지");
    git(["checkout", "main"]);
    commit("본선");
    git(["merge", "--no-ff", "topic", "-m", "머지"], { author: { name: "honggildong", email: FOREIGN_EMAIL } });
    const result = check([base, git(["rev-parse", "HEAD"])]);
    expect(result.status).toBe(1);
    expect(result.output).toContain("작성자 메일");
  });

  it("기준 커밋까지의 예전 이력은 보지 않는다", () => {
    const old = commit("예전", { author: { name: "honggildong", email: FOREIGN_EMAIL } });
    const head = commit("새 변경");
    expect(check([old, head]).status).toBe(0);
  });

  it("읽을 수 없는 범위와 잘못된 인자는 종료 코드 2 다", () => {
    expect(check([base, "0".repeat(40)]).status).toBe(2);
    expect(check(["--all", base]).status).toBe(2);
    expect(check(["", base]).status).toBe(2);
    expect(check([base]).status).toBe(2);
  });

  it("얕은 복제는 범위가 잘릴 수 있어 종료 코드 2 다", () => {
    commit("변경");
    const shallow = join(root, "shallow");
    git(["clone", "--depth", "1", `file://${root}`, shallow]);
    expect(check(["HEAD", "HEAD"], shallow).status).toBe(2);
  });
});
