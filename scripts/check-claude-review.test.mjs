import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const script = resolve("scripts/check-claude-review.mjs");
const head = "a".repeat(40);
const limit = "You've hit your weekly limit · resets 6am (Asia/Seoul)";
const result = {
  type: "result",
  subtype: "success",
  is_error: true,
  result: limit,
};
const rejected = {
  type: "assistant",
  parent_tool_use_id: null,
  error: "rate_limit",
  message: { content: [{ type: "text", text: limit }] },
};

function run(messages, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "check-claude-review-"));
  try {
    const executionFile = join(dir, "execution.json");
    const summary = join(dir, "summary.md");
    const output = join(dir, "output.txt");
    if (messages !== undefined) {
      writeFileSync(executionFile, typeof messages === "string" ? messages : JSON.stringify(messages));
    }
    writeFileSync(summary, "");
    writeFileSync(output, "");
    const child = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: {
        EXECUTION_FILE: executionFile,
        REVIEW_HEAD: head,
        REVIEW_OUTCOME: "failure",
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_OUTPUT: output,
        ...options,
      },
    });
    return {
      exit: child.status,
      log: child.stdout + child.stderr,
      summary: readFileSync(summary, "utf8"),
      output: readFileSync(output, "utf8"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("구독 사용량 소진이면 대상 커밋과 Codex 안내만 남긴다", () => {
  const check = run([rejected, result]);
  expect(check.exit).toBe(0);
  expect(check.log).toContain("::warning");
  expect(check.summary).toContain(head);
  expect(check.summary).toContain("Codex");
  expect(check.log + check.summary).not.toContain(limit);
  expect(check.output).toBe("quota=true\n");
});

test("정상 리뷰가 끝났으면 사용량 경고 없이 통과한다", () => {
  const check = run([rejected, { ...result, is_error: false, result: "리뷰 완료" }], {
    REVIEW_OUTCOME: "success",
  });
  expect(check).toEqual({ exit: 0, log: "", summary: "", output: "" });
});

test.each([
  ["실행 파일 누락", undefined],
  ["실행 파일 손상", "[{"],
  ["최종 결과 누락", [rejected]],
  ["일반 API 속도 제한", [rejected, { ...result, result: "API Error: 429 Too Many Requests" }]],
  ["서버 장애", [rejected, { ...result, subtype: "error_during_execution", errors: ["Server error"] }]],
  ["본문에서 사용량 메시지를 인용한 모델 답변", [{ ...rejected, error: undefined }, result]],
  ["서브에이전트에서만 발생한 소진", [{ ...rejected, parent_tool_use_id: "tool-id" }, result]],
  ["사용량 오류 이후 본 세션에서 발생한 인증 오류", [rejected, { ...rejected, error: "authentication_failed" }, result]],
])("%s이면 실행 실패를 유지한다", (_scenario, messages) => {
  const check = run(messages);
  expect(check.exit).toBe(1);
  expect(check.log).toContain("::error");
  expect(check.summary + check.output).toBe("");
});

test("Action이 성공을 보고했어도 실행 결과가 빠지면 실패한다", () => {
  const check = run(undefined, { REVIEW_OUTCOME: "success" });
  expect(check.exit).toBe(1);
});

test("Claude가 결과를 냈어도 Action의 다른 실패는 유지한다", () => {
  const check = run([rejected, { ...result, is_error: false }]);
  expect(check.exit).toBe(1);
  expect(check.output).toBe("");
});

test("대상 커밋을 확인할 수 없으면 소진 안내로 실패를 가리지 않는다", () => {
  const check = run([rejected, result], { REVIEW_HEAD: "" });
  expect(check.exit).toBe(1);
  expect(check.output).toBe("");
});
