import { Command } from "commander";
import chalk from "chalk";
import { createSkillManagerContext } from "../skill/context.js";
import {
  inspectSkill,
  SKILL_AGENTS,
  SKILL_AGENT_NAMES,
  type SkillStatus,
} from "../skill/manager.js";
import { getConfig, readConfigFileSecurity, readSessionCookie } from "../config/store.js";
import { getConfigFileSecurityFixAdvice } from "../config/file-security.js";
import { getCacheStats } from "../cache/store.js";
import { createClient } from "../api/dooray-client.js";
import { isConfigComplete, WEB_AUTH_WARNING } from "../config/web-auth.js";
import type { Config } from "../config/types.js";
import { WEB_ONLY_COMMANDS } from "@/commands/web-support.js";
import { checkMailLogin, type MailLoginResult } from "@/api/mail/login-check.js";

function formatSkillStatus(status: SkillStatus): string {
  switch (status.status) {
    case "current":
      return chalk.green(`✅ 최신 (${status.currentVersion})`);
    case "missing":
      return chalk.red("❌ 미설치 — dooray skill install");
    case "outdated":
      return chalk.yellow(
        `⚠️ 오래됨 (${status.installedVersion ?? "unknown"} → ${status.currentVersion}) — dooray skill update`,
      );
    case "broken":
      return chalk.yellow("⚠️ 링크 깨짐 — dooray skill update");
    case "corrupt":
      return chalk.yellow("⚠️ 관리 저장소 정보 손상 — dooray skill update --force");
    case "unmanaged":
      return chalk.yellow(
        "⚠️ 관리되지 않는 항목 — dooray skill update --force",
      );
    case "modified":
      return chalk.yellow("⚠️ 수정됨 — dooray skill update --force");
  }
}

/**
 * API 에 실제로 접속되는지 확인한다.
 *
 * `--json` 과 텍스트 모드가 같은 판정을 쓰도록 분리했다.
 * 설정이 갖춰지지 않은 경우는 부르는 쪽이 `skipped` 로 처리한다.
 */
async function probeApiConnection(config: Config): Promise<{ status: "ok" | "failed"; name?: string; message: string }> {
  try {
    const response = await createClient(config).getMe();
    return { status: "ok", name: response.result.name, message: "API 연결에 성공했습니다." };
  } catch (error) {
    return { status: "failed", message: error instanceof Error ? error.message : "API 연결에 실패했습니다." };
  }
}

interface DoctorCheck {
  id: string;
  status: "pass" | "warn" | "fail";
  message: string;
  fix?: string;
}

/** 메일은 선택 기능이라 설정하지 않은 경우는 통과로 둔다. */
function toMailCheck(result: MailLoginResult): DoctorCheck {
  // 인증 실패만 사용자가 고쳐야 하는 실패다. 연결 실패와 응답 없음은 VPN 밖이나 서버의 일시 장애일 수 있어 경고로 둔다.
  const status = result.status === "ok" || result.status === "not-configured" ? "pass"
    : result.status === "auth-failed" ? "fail"
    : "warn";
  return { id: "mail-login", status, message: result.message, ...(result.fix && { fix: result.fix }) };
}

function printMailResult(result: MailLoginResult): void {
  const line = result.status === "ok" ? chalk.green("✅ 로그인 성공")
    : result.status === "not-configured" ? chalk.gray("설정 안 됨")
    : result.status === "incomplete" ? chalk.yellow("⚠️ 설정이 덜 됨")
    : result.status === "auth-failed" ? chalk.red("❌ 인증 실패")
    : result.status === "timeout" ? chalk.yellow("⚠️ 응답 없음")
    : chalk.yellow("⚠️ 연결 실패");
  console.log(`  메일(IMAP): ${line}`);
  if (result.status !== "ok" && result.status !== "not-configured") console.log(`  ${result.message}`);
  if (result.fix) console.log(`  할 일: ${result.fix}`);
}

/** API 키 방식의 연결 확인과 별도로 웹 전용 명령의 쿠키 설정만 살핀다. */
async function checkWebOnlySession(): Promise<DoctorCheck> {
  const id = "session-cookie";
  const label = `웹 전용 명령(${WEB_ONLY_COMMANDS.join(", ")})의 SESSION 쿠키`;
  const fix = "dooray config set tenant-name <tenant> 로 테넌트를 설정하고 dooray config set session-cookie - 로 쿠키를 저장하세요.";
  try {
    if (await readSessionCookie()) {
      return { id, status: "warn", message: `${label}: 설정됨. ${WEB_AUTH_WARNING}`, fix };
    }
    return { id, status: "pass", message: `${label}: 미설정(선택)`, fix };
  } catch {
    return { id, status: "warn", message: `${label}: 읽기 실패`, fix };
  }
}

export const doctorCommand = new Command("doctor")
  .description("설정 및 환경 진단")
  .option("--json", "JSON 형식으로 출력")
  .action(async (opts: { json?: boolean }, command: Command) => {
    const config = await getConfig();
    const apiKeyOk = config.state === "ok" && !!config.config.apiKey;
    const baseUrlOk = config.state === "ok" && !!config.config.baseUrl;
    const authMode = config.state === "ok" ? config.config.authMode ?? "api-key" : "api-key";
    const missing = config.state === "ok" ? isConfigComplete(config.config) : ["config"];
    const complete = missing.length === 0;
    const json = opts.json || !!command.parent?.opts().json;
    const checks: DoctorCheck[] = [];
    const webOnlySession = config.state === "ok" && authMode === "api-key" ? await checkWebOnlySession() : undefined;
    if (config.state === "ok") {
      checks.push({ id: "config", status: "pass", message: "설정 파일을 읽었습니다." });
      checks.push({ id: "auth-mode", status: authMode === "web" ? "warn" : "pass", message: authMode === "web" ? WEB_AUTH_WARNING : "API 키 방식을 사용합니다." });
      if (authMode === "web") {
        for (const [id, label] of [["session-cookie", "SESSION 쿠키"], ["tenant-name", "테넌트 이름"]]) {
          const ok = !missing.includes(id);
          checks.push({ id, status: ok ? "pass" : "fail", message: `${label}: ${ok ? "설정됨" : "미설정 또는 올바르지 않음"}`, ...(!ok && { fix: "dooray setup" }) });
        }
      } else checks.push({ id: "api-key", status: apiKeyOk ? "pass" : "fail", message: apiKeyOk ? "API 키가 설정되어 있습니다." : "API 키가 없습니다.", ...(!apiKeyOk && { fix: "dooray setup" }) });
      if (webOnlySession) checks.push(webOnlySession);
      checks.push({ id: "base-url", status: !missing.includes("base-url") ? "pass" : "fail", message: !missing.includes("base-url") ? "Base URL 이 설정되어 있습니다." : "Base URL 이 없거나 웹 방식에 맞지 않습니다.", ...(missing.includes("base-url") && { fix: "dooray setup" }) });
    } else {
      const message = config.state === "absent" ? "설정 파일이 없습니다."
        : config.state === "invalid" ? `설정 파일이 손상되었습니다: ${config.reason}`
        : config.source === "keychain" ? `키체인에서 설정의 비밀값을 읽지 못했습니다: ${config.reason}`
        : `설정 파일을 읽지 못했습니다: ${config.reason}`;
      checks.push({ id: "config", status: "fail", message, ...(config.state === "absent" && { fix: "dooray setup" }) });
    }

    const canInspectSecurity = config.state === "ok" || (config.state === "unreadable" && config.source === "keychain");
    const findings = canInspectSecurity ? await readConfigFileSecurity() : [];
    const { fixes, explanation } = getConfigFileSecurityFixAdvice(findings);
    if (canInspectSecurity) {
      checks.push({
        id: "config-file-security",
        status: findings.some((finding) => finding.status === "fail") ? "fail" : findings.length ? "warn" : "pass",
        message: findings.length ? findings.map((finding) => finding.message).join("\n") : "설정 파일의 비밀값과 권한에 문제가 없습니다.",
        ...(fixes.length && { fix: fixes.join("\n") }),
      });
    }
    if (!json) {
      console.log(chalk.bold("\n🔍 Dooray CLI 진단\n"));
  
      // Config checks
      if (config.state === "invalid") {
        console.log(`  설정 파일: ${chalk.red("❌ 손상")}`);
        console.log(`  이유:      ${config.reason}`);
      } else if (config.state === "unreadable" && config.source === "keychain") {
        // 키체인 실패는 이유에 대처 방법이 이미 들어 있다.
        console.log(`  키체인:    ${chalk.red("❌ 읽기 실패")}`);
        console.log(`  이유:      ${config.reason}`);
      } else if (config.state === "unreadable") {
        console.log(`  설정 파일: ${chalk.red("❌ 읽기 실패")}`);
        console.log(`  이유:      ${config.reason}`);
        console.log("  파일 권한을 확인하세요.");
      } else {
        // state 가 ok 일 때만 config 에 접근할 수 있다. 지역 변수로 좁힘을 캐시해
        // 템플릿 안에서 도달 불가 분기를 만들지 않는다.
        const okConfig = config.state === "ok" ? config.config : undefined;
        console.log(`  인증 방식: ${authMode}`);
        if (authMode === "web") {
          console.log(chalk.yellow(`  ⚠ ${WEB_AUTH_WARNING}`));
          console.log(`  SESSION 쿠키: ${okConfig?.sessionCookie ? "설정됨" : "미설정"}`);
          console.log(`  테넌트 이름: ${missing.includes("tenant-name") ? "미설정 또는 올바르지 않음" : "설정됨"}`);
        } else {
          console.log(`  API Key:  ${apiKeyOk ? chalk.green("✅ 설정됨") : chalk.red("❌ 미설정")}`);
          if (webOnlySession) {
            console.log(`  ${webOnlySession.message}`);
            console.log(`  ${webOnlySession.fix}`);
          }
        }
        console.log(`  Base URL: ${okConfig?.baseUrl ? chalk.green(`✅ ${okConfig.baseUrl}`) : chalk.red("❌ 미설정")}`);
      }
  
      if (canInspectSecurity) {
        console.log(chalk.bold("\n🔐 보안\n"));
        if (findings.length === 0) console.log(chalk.green("  ✅ 설정 파일의 비밀값과 권한에 문제가 없습니다."));
        for (const finding of findings) {
          console.log(finding.status === "fail" ? chalk.red(`  ❌ ${finding.message}`) : chalk.yellow(`  ⚠️ ${finding.message}`));
        }
        if (fixes.length) {
          console.log(`  ${explanation}`);
          for (const fix of fixes) console.log(`  수정: ${fix}`);
        }
      }
      if (complete) console.log(chalk.bold("\n🌐 API 연결 테스트\n"));
    }
    const probe = complete && config.state === "ok" ? await probeApiConnection(config.config) : undefined;
    const apiConnection = probe?.status ?? "skipped";
    if (apiConnection !== "skipped") checks.push({
      id: "api-connection", status: apiConnection === "ok" ? "pass" : "fail",
      message: probe!.message,
    });
    if (!json && complete) {
      if (apiConnection === "ok") console.log(`  연결:     ${chalk.green("✅ 성공")} (${probe?.name})`);
      else console.log(chalk.red(`  연결:     ❌ 실패 — ${probe?.message}`));
    }

    // 메일은 API 인증과 따로 IMAP 앱 비밀번호를 쓴다. 비밀번호를 바꾸면 이것만 끊길 수 있어 로그인까지 확인한다.
    if (!json && config.state === "ok") console.log(chalk.bold("\n📧 메일 연결 테스트\n"));
    const mail = config.state === "ok" ? await checkMailLogin(config.config) : undefined;
    if (mail) checks.push(toMailCheck(mail));
    process.exitCode = checks.some((check) => check.status === "fail") ? 1 : 0;
    if (json) {
      const payload: Record<string, unknown> = {
        configState: config.state,
        apiKeyOk,
        baseUrlOk,
        authMode,
      };
      // 텍스트 모드가 이유를 보여주므로 JSON 도 같이 담는다.
      // 담지 않으면 자동화가 손상과 읽기 실패의 원인을 알 방법이 없다.
      if (config.state === "invalid" || config.state === "unreadable") {
        payload.reason = config.reason;
      }
      // 텍스트 모드는 키체인 실패와 파일 읽기 실패를 다른 줄로 보인다. JSON 도 구분할 수 있게 한다.
      if (config.state === "unreadable") {
        payload.source = config.source ?? "file";
      }
      // 진단 명령이므로 「설정이 되었는가」 와 「실제로 접속되는가」 를 함께 낸다.
      // 설정이 갖춰지지 않아 시도하지 않은 경우를 skipped 로 구분한다.
      payload.apiConnection = apiConnection;
      payload.mailLogin = mail?.status ?? "skipped";
      payload.checks = checks;
      payload.skill = await inspectSkill(createSkillManagerContext());
      console.log(JSON.stringify(payload, null, 2));
      return;
    }

    if (mail) printMailResult(mail);

    // Cache checks
    const stats = await getCacheStats();

    console.log(chalk.bold("\n📦 캐시 상태\n"));
    console.log(`  내 정보:    ${stats.me ? chalk.green(`${stats.me.name} (${stats.me.id})`) : chalk.gray("없음")}`);
    console.log(`  프로젝트:   ${stats.projectCount}개`);
    console.log(`  멤버:       ${stats.memberProjectCount}개 프로젝트`);
    console.log(`  워크플로우: ${stats.workflowProjectCount}개 프로젝트`);
    console.log(`  Tag 캐시 (프로젝트 수): ${stats.tagProjectCount}`);
    console.log(`  Milestone 캐시 (프로젝트 수): ${stats.milestoneProjectCount}`);
    console.log(`  Member Group 캐시 (프로젝트 수): ${stats.memberGroupProjectCount}`);

    // Claude Code·Codex 스킬 검증
    console.log(chalk.bold("\n🔧 Claude Code·Codex 스킬\n"));
    const skillStatus = await inspectSkill(createSkillManagerContext());
    for (const agent of SKILL_AGENTS) {
      const target = skillStatus.agents[agent];
      console.log(`  ${SKILL_AGENT_NAMES[agent]}: ${formatSkillStatus(target)}`);
      console.log(`  설치 경로:   ${target.destination}`);
      console.log(`  링크 대상:   ${target.linkTarget ?? "-"}`);
    }

    // Summary
    console.log();
    if (complete && process.exitCode === 1) {
      console.log(chalk.red("❌ 진단에서 실패한 항목을 확인하세요."));
    } else if (complete) {
      console.log(chalk.green("✓ 기본 설정이 완료되었습니다."));
    } else if (config.state === "invalid") {
      console.log(chalk.yellow("⚠ 설정 파일이 손상되었습니다."));
    } else if (config.state === "unreadable" && config.source === "keychain") {
      console.log(chalk.yellow("⚠ 키체인에서 설정의 비밀값을 읽지 못했습니다."));
    } else if (config.state === "unreadable") {
      console.log(chalk.yellow("⚠ 설정 파일을 읽지 못했습니다."));
    } else {
      console.log(chalk.yellow("⚠ 설정이 필요합니다:"));
      console.log(chalk.yellow("  dooray setup"));
    }
    console.log();
  });
