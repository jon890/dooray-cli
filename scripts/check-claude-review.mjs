// Claude Code Action의 비공개 실행 파일을 읽어 사용량 소진과 실행 실패를 구분한다.
// SDK 메시지의 원문은 공개 CI 로그나 요약에 쓰지 않는다.
import { appendFileSync, readFileSync } from "node:fs";

// Claude Code가 구독 사용량 소진을 알릴 때 쓰는 문장이다. API의 일반 429도
// rate_limit으로 표시되므로 오류 태그와 이 문장이 둘 다 필요하다.
const usageLimit = /^You(?:'ve| have) hit your (?:(?:weekly|5-hour|session|daily|Opus|Sonnet) )?limit(?:\s*[·•]\s*resets\s+[^\r\n]+)?\.?$/i;

function isUsageLimit(message) {
  return typeof message === "string" && usageLimit.test(message.trim());
}

function classify(messages, outcome) {
  if (!Array.isArray(messages)) return "failure";
  const result = messages.at(-1);
  if (result?.type !== "result" || result.subtype !== "success") return "failure";

  if (outcome === "success" && result.is_error === false) return "success";
  if (result.is_error !== true) return "failure";

  // 최종 응답 직전의 본 세션 오류만 본다. 도구 출력이나 서브에이전트가 인용한 문구,
  // 앞선 재시도에서 회복된 오류는 현재 실패의 근거가 될 수 없다.
  const assistant = messages.findLast(
    (message) => message?.type === "assistant" && message.parent_tool_use_id === null,
  );
  const taggedLimit = assistant?.error === "rate_limit" && assistant.message?.content?.some(
    (part) => part?.type === "text" && isUsageLimit(part.text),
  );
  return taggedLimit && isUsageLimit(result.result) ? "quota" : "failure";
}

const { EXECUTION_FILE, REVIEW_OUTCOME, REVIEW_HEAD } = process.env;
let status = "failure";
try {
  status = classify(JSON.parse(readFileSync(EXECUTION_FILE, "utf8")), REVIEW_OUTCOME);
} catch {
  // 실행 파일이 없거나 손상됐으면 실패로 처리한다.
}

if (status === "quota" && /^[0-9a-f]{40}$/.test(REVIEW_HEAD ?? "")) {
  const summary = `Claude 사용량 소진으로 \`${REVIEW_HEAD}\` 리뷰를 마치지 못했습니다. 병합 전에 담당자가 최신 커밋의 Codex 리뷰를 확인합니다. 완료된 리뷰가 없으면 직접 요청합니다.`;
  console.log("::warning title=Claude 사용량 소진::Claude 리뷰를 마치지 못했습니다. 병합 전에 최신 커밋의 Codex 리뷰를 확인하세요.");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  appendFileSync(process.env.GITHUB_OUTPUT, "quota=true\n");
} else if (status !== "success") {
  console.error("::error::Claude 리뷰가 실패했거나 유효한 최종 결과를 확인할 수 없습니다.");
  process.exitCode = 1;
}
