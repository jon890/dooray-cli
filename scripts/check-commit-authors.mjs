#!/usr/bin/env node
// PR 커밋의 작성자 정보에 회사 메일이나 소속이 들어갔는지 검사한다.
//
// 파일 내용은 `check-pii.mjs` 가 보고, 이 스크립트는 커밋의 작성자, 커미터,
// `Co-Authored-By` 줄을 본다. 머지 커밋도 본다.
//
// 사용법: node scripts/check-commit-authors.mjs <기준 커밋> <끝 커밋>
// 기준에는 없고 끝에는 있는 커밋만 본다. 위반이면 종료 코드 1, 깨끗하면 0,
// 범위를 읽지 못하면 2 다. 얕은 복제는 범위가 잘려도 알 수 없어 2 로 끝낸다.
//
// 메일은 허용 목록으로만 판단한다. 회사 도메인을 금지 목록에 적으면 그 자체가 노출이다.
// CI 로그도 공개되므로 위반을 출력할 때 이름과 메일 값은 쓰지 않는다.
//
// PR 에서만 돌린다. 이미 공개된 이력은 고치지 않으므로 전체 이력을 보면 항상 실패한다.

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 정확히 일치해야 한다. 하위 도메인은 따로 적는다.
export const OK_EMAIL_DOMAINS = [
  // GitHub noreply 와, GitHub 이 만드는 머지 커밋의 커미터
  "users.noreply.github.com",
  "github.com",
  // 널리 쓰는 공개 메일
  "gmail.com",
  "naver.com",
  "daum.net",
  "hanmail.net",
  "kakao.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "yahoo.com",
  "proton.me",
  "protonmail.com",
  // 코딩 도구가 붙이는 주소
  "anthropic.com",
  "cursor.com",
  "openai.com",
  // 가상 예시
  "example.com",
];

const EMAIL_PATTERN = /[^\s<>()"',;]+@[^\s<>()"',;]+/g;
const COAUTHOR_PATTERN = /^[ \t]*co-authored-by[ \t]*:(.*)$/gim;

const EMAIL_VIOLATION = "허용 목록에 없는 메일 도메인";
const NAME_VIOLATION = "이름에 `/` 로 나눈 소속 표기";

function isAllowedEmail(email) {
  const at = email.lastIndexOf("@");
  return at > 0 && OK_EMAIL_DOMAINS.includes(email.slice(at + 1).toLowerCase());
}

function checkIdentity(label, name, email) {
  const found = [];
  if (name.includes("/")) {
    found.push({ field: `${label} 이름`, kind: NAME_VIOLATION });
  }
  if ((name.match(EMAIL_PATTERN) ?? []).some((value) => !isAllowedEmail(value))) {
    found.push({ field: `${label} 이름`, kind: EMAIL_VIOLATION });
  }
  if (email !== null && !isAllowedEmail(email)) {
    found.push({ field: `${label} 메일`, kind: EMAIL_VIOLATION });
  }
  return found;
}

export function findViolations(commit) {
  const found = [
    ...checkIdentity("작성자", commit.authorName, commit.authorEmail),
    ...checkIdentity("커미터", commit.committerName, commit.committerEmail),
  ];

  for (const [, value] of commit.message.matchAll(COAUTHOR_PATTERN)) {
    // `이름 <메일>` 모양이 아니면 줄 전체를 이름으로 본다. 그 안의 메일도 검사된다.
    const match = value.trim().match(/^(.*?)<([^<>]*)>$/);
    const name = match ? match[1].trim() : value.trim();
    const email = match ? match[2].trim() : null;
    found.push(...checkIdentity("Co-Authored-By", name, email));
  }

  return found;
}

function git(cwd, args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function readCommits(base, head, cwd = process.cwd()) {
  if (git(cwd, ["rev-parse", "--is-shallow-repository"]).trim() !== "false") {
    throw new Error("얕은 복제라 범위 전체를 읽을 수 없다");
  }

  const [from, to] = [base, head].map((ref) =>
    git(cwd, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).trim(),
  );
  const output = git(cwd, [
    "log",
    "-z",
    "--no-show-signature",
    "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B",
    `${from}..${to}`,
  ]);

  const fields = output.split("\0");
  const commits = [];
  for (let index = 0; index + 5 < fields.length; index += 6) {
    const [sha, authorName, authorEmail, committerName, committerEmail, message] = fields.slice(index, index + 6);
    commits.push({ sha, authorName, authorEmail, committerName, committerEmail, message });
  }
  return commits;
}

const HELP = `
고치는 방법

1. GitHub 의 Settings > Emails 에서 noreply 주소(<id>+<사용자이름>@users.noreply.github.com)를 확인한다.
2. 이 저장소의 작성자 정보를 바꾼다. 이름에는 팀이나 회사를 붙이지 않는다.
     git config user.name "<GitHub 사용자이름>"
     git config user.email "<id>+<GitHub 사용자이름>@users.noreply.github.com"
3. 이미 만든 커밋의 작성자를 다시 쓴다. 원격 이름은 대상 저장소를 가리키는 것이다(fork 면 보통 upstream).
     git fetch <원격 이름> main
     git rebase --rebase-merges <원격 이름>/main --exec "git commit --amend --no-edit --reset-author"
   Co-Authored-By 줄이 걸렸으면 "git rebase -i <원격 이름>/main" 에서 그 커밋을 reword 로 골라 줄을 고친다.
4. 자기 PR 브랜치에만 다시 올린다. main 에는 올리지 않는다.
     git push --force-with-lease`;

export function main(args, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  if (args.length !== 2 || args.some((arg) => arg === "")) {
    console.error("사용법: node scripts/check-commit-authors.mjs <기준 커밋> <끝 커밋>");
    return 2;
  }

  let commits;
  try {
    commits = readCommits(args[0], args[1], cwd);
  } catch {
    // git 의 오류 문구에는 인자가 그대로 들어가므로 옮기지 않는다.
    console.error("커밋 작성자 검사 실패: 커밋 범위를 읽을 수 없다. 두 커밋이 있고 얕은 복제가 아닌지 확인한다.");
    return 2;
  }

  const lines = commits.flatMap((commit) =>
    findViolations(commit).map(({ field, kind }) => `${commit.sha.slice(0, 10)}: ${field}: ${kind}`),
  );

  if (lines.length > 0) {
    console.log(`[위반] 커밋 작성자 정보\n${lines.join("\n")}\n${HELP}`);
    return 1;
  }

  console.log(`커밋 작성자 검사 통과 (커밋 ${commits.length}개)`);
  return 0;
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  process.exitCode = main(process.argv.slice(2));
}
