/**
 * 설정 파일의 평문 비밀값과 권한을 평가한다. 값과 파일 시스템은 결과에 노출하지 않는다.
 *
 * 문제를 찾아도 파일은 고치지 않고 경고한다. 읽을 때 옮기거나 권한을 맞추면 조회 명령이 설정 파일을
 * 고치게 되고, 동시에 도는 CLI 들이 같은 파일을 쓰는 경쟁이 생긴다.
 * 경고는 `doctor` 만이 아니라 설정을 읽는 명령마다 낸다. 2026-11-13 개발자 PC 에서 CLI 가 아닌 무언가가
 * `config.json` 을 0644 로 써 `apiKey`·`imapPassword` 평문이 다른 계정에 읽히는 채로 남았는데 CLI 가
 * 알리지 않았다. 같은 PC 의 캐시는 0755·0644 로 멤버 이름·메일과 프로젝트 목록을 보였다
 * (그래서 캐시는 폴더 0700, 파일 0600 으로 쓴다).
 *
 * `config set` 으로 풀 수 없는 평문(비밀 저장소가 없는 OS, 키체인에 넣을 수 없는 값)은 `doctor` 경고로만
 * 보인다. 꺼지지 않는 경고가 매번 뜨면 다른 경고까지 무시하게 된다.
 * macOS 와 Linux 가 `config.json` 을 동기화하면, 안내대로 `config set` 을 돌리는 순간 파일에서 평문이 빠져
 * Linux 쪽이 「설정 미완료」 가 된다. POSIX 권한이 늘 넓게 보이는 파일 시스템에서는 권한 경고가 풀리지 않는다.
 */
import { SECRET_FIELDS, isStorableSecret, type SecretField } from "./secret-store.js";

export interface ConfigFileSecurityInput {
  platform: NodeJS.Platform;
  mode?: number;
  stored: Partial<Record<SecretField, string>> & { trackLastRun?: boolean };
  hasSecretStore: boolean;
}

export interface ConfigFileSecurityFinding {
  kind: "plaintext-secret" | "plaintext-unstorable" | "wide-permission" | "plaintext-no-store";
  status: "warn" | "fail";
  fields: SecretField[];
  message: string;
  fix?: string;
}

/** 호출부가 고른 발견에 대해 수정 명령과 저장 효과를 한곳에서 만든다. */
export function getConfigFileSecurityFixAdvice(findings: readonly ConfigFileSecurityFinding[]): {
  fixes: string[];
  explanation?: string;
} {
  const fixes = [...new Set(findings.flatMap((finding) => finding.fix ? [finding.fix] : []))];
  if (fixes.length === 0) return { fixes };
  return {
    fixes,
    explanation: findings.some((finding) => finding.kind === "plaintext-secret")
      ? "다시 저장하면 비밀값이 키체인으로 옮겨지고 파일 권한이 0600 이 됩니다."
      : "다시 저장하면 파일 권한이 0600 이 됩니다.",
  };
}

export function assessConfigFileSecurity({
  platform, mode, stored, hasSecretStore,
}: ConfigFileSecurityInput): ConfigFileSecurityFinding[] {
  const fields = SECRET_FIELDS.filter((field) => !!stored[field]);
  if (fields.length === 0) return [];
  const findings: ConfigFileSecurityFinding[] = [];
  const fix = `dooray config set track-last-run ${stored.trackLastRun === true ? "true" : "false"}`;

  if (hasSecretStore) {
    const storable = fields.filter((field) => isStorableSecret(stored[field]!));
    const unstorable = fields.filter((field) => !isStorableSecret(stored[field]!));
    if (storable.length) findings.push({
      kind: "plaintext-secret", status: "fail", fields: storable,
      message: `config.json 에 비밀값(${storable.join(", ")})이 평문으로 저장되어 있습니다.`, fix,
    });
    if (unstorable.length) findings.push({
      kind: "plaintext-unstorable", status: "warn", fields: unstorable,
      message: `config.json 의 비밀값(${unstorable.join(", ")})은 키체인에 옮길 수 없어 평문으로 남아 있습니다. 값을 바꾸면 키체인으로 옮겨집니다.`,
    });
  } else {
    findings.push({
      kind: "plaintext-no-store", status: "warn", fields,
      message: `config.json 에 비밀값(${fields.join(", ")})이 평문으로 저장되어 있습니다. 이 OS 는 암호화 저장소를 아직 지원하지 않습니다.`,
    });
  }
  if (platform !== "win32" && mode !== undefined && (mode & 0o077) !== 0) {
    findings.push({
      kind: "wide-permission", status: "fail", fields,
      message: `비밀값(${fields.join(", ")})이 든 config.json 을 다른 계정이 읽거나 쓸 수 있습니다. 파일 권한을 0600 으로 제한하세요.`, fix,
    });
  }
  return findings;
}
