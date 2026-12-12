/** `drive link create` 의 `--scope`, `--expire` 를 공식 API 값으로 바꾼다. 잘못된 값은 API 호출 전에 종료 코드 3 이다. */
import type { DriveLinkScope } from "@/api/drive/types.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";

/** CLI 의 짧은 이름과 공식 범위(스펙 DECISION12). */
export const LINK_SCOPES: Record<string, DriveLinkScope> = {
  member: "member",
  guest: "memberAndGuest",
  external: "memberAndGuestAndExternal",
};

export const DEFAULT_LINK_EXPIRE = "7d";

export function parseLinkScope(value: string): DriveLinkScope {
  const scope = Object.hasOwn(LINK_SCOPES, value) ? LINK_SCOPES[value] : undefined;
  if (!scope) {
    throw new DoorayCliError(`--scope 는 member, guest, external 중 하나여야 합니다: ${sanitizeForTerminal(value)}`, EXIT_PARAM_ERROR);
  }
  return scope;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 로컬 시각을 오프셋을 붙인 ISO 8601 로 쓴다. 예: `2026-12-19T23:59:59+09:00`. */
export function formatLocalIso(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    + `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * `7d` 는 지금부터 7일 뒤 같은 시각, `YYYY-MM-DD` 는 그날 로컬 23:59:59 다(스펙 DECISION11).
 * 0 이하 기간과 지난 날짜는 받지 않는다. 오늘 날짜는 받는다. 상한은 서버가 정한다(스펙 DECISION23).
 */
export function parseLinkExpire(value: string, now: Date): string {
  const days = /^(\d+)d$/.exec(value);
  if (days) {
    const n = Number(days[1]);
    if (n <= 0) throw new DoorayCliError("--expire 기간은 1일 이상이어야 합니다.", EXIT_PARAM_ERROR);
    const at = new Date(now);
    at.setDate(at.getDate() + n);
    return formatLocalIso(at);
  }
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) {
    const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
    const at = new Date(year, month - 1, day, 23, 59, 59);
    if (at.getFullYear() !== year || at.getMonth() !== month - 1 || at.getDate() !== day) {
      throw new DoorayCliError(`--expire 날짜가 올바르지 않습니다: ${sanitizeForTerminal(value)}`, EXIT_PARAM_ERROR);
    }
    if (at.getTime() < now.getTime()) throw new DoorayCliError("--expire 날짜가 이미 지났습니다.", EXIT_PARAM_ERROR);
    return formatLocalIso(at);
  }
  throw new DoorayCliError(`--expire 는 7d 같은 일 단위 기간이나 YYYY-MM-DD 날짜여야 합니다: ${sanitizeForTerminal(value)}`, EXIT_PARAM_ERROR);
}
