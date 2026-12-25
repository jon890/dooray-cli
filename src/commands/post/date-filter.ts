/**
 * `post list` 의 `--created`·`--updated` 값을 업무 목록 API 의 `createdAt`·`updatedAt` 값으로 확정하는 순수 함수.
 *
 * `A~B`, `A~`, `~B`, `prev-<N>d`(N 은 1 이상)를 받는다. A·B 는 `YYYY-MM-DD` 또는 offset 이 붙은 ISO8601 이다.
 * 날짜만 주면 그 날짜의 지역 offset 으로 A 는 00:00:00, B 는 23:59:59 로 늘린다.
 * 비운 쪽은 `OPEN_START`·`OPEN_END` 로 채워 공식 문서의 `A~B` 형태로 보낸다.
 * 서버가 거절하는 형태는 API 를 부르기 전에 `EXIT_PARAM_ERROR` 로 거른다. 서버의 `Invalid request param` 만으로는
 * 무엇이 틀렸는지 알 수 없어서다. 실측 값은 `docs/api/post-list.md` 에 있다.
 *
 * - 날짜만 준 B 를 다음 날 00:00:00 으로 늘리지 않는다. 끝 경계의 1초를 놓칠 수 있지만 캘린더와 같게 넓힌다.
 *   시작 경계도 같은 1초를 놓쳐 끝만 고치면 대칭이 맞지 않는다.
 * - 날짜 하나만 준 값은 받지 않는다. "그 날 하루" 인지 "그 날부터" 인지 헷갈린다.
 * - 구분자는 공식 표기 `~` 하나다. `~B` 는 셸 틸드 확장에 걸려(zsh 는 CLI 에 닿기 전에 끊는다) 따옴표를 안내한다.
 */

import { DoorayCliError } from "../../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../../utils/exit-codes.js";
import {
  DAY_END,
  DAY_START,
  type DayTime,
  expandLocalDate,
  isDateOnlyForm,
  parseIsoInstant,
  parseLocalDate,
} from "../../utils/local-date.js";

export type DateFilterOption = "created" | "updated";

/** `prev-0d` 는 서버가 오류 없이 0건을 준다(실측). 빈 결과가 실수를 숨기지 않게 N 은 1 이상만 받는다. */
const PREV_DAYS = /^prev-[1-9]\d*d$/;

/**
 * `~B` 의 빈 시작을 채울 값.
 *
 * 서버는 끝만 준 `~B` 를 400 으로 거절하고 `1970-01-01T00:00:00Z~B` 는 받는다(실측).
 * 업무가 이보다 앞서 만들어졌을 리 없으므로 "처음부터" 와 같다.
 */
export const OPEN_START = "1970-01-01T00:00:00Z";

/**
 * `A~` 의 빈 끝을 채울 값.
 *
 * 공식 문서의 기간 형태는 `today`·`thisweek`·`prev-{N}d`·`next-{N}d`·`A~B` 다섯 가지이고 `A~` 는 없다.
 * 끝을 채워 문서에 있는 `A~B` 로 보낸다. 서버는 `A~` 와 같은 결과를 준다(실측).
 * `9999-12-31T23:59:59Z` 는 HTTP 500 이라 상한 근처를 피한다.
 */
export const OPEN_END = "2999-12-31T23:59:59Z";

function paramError(option: DateFilterOption, value: string, reason: string): DoorayCliError {
  return new DoorayCliError(
    `--${option} 값을 읽을 수 없습니다: "${value}" (${reason}. ` +
      `예: 2026-09-01~2026-09-30, 2026-09-01~, "~2026-09-30", ` +
      `2026-09-01T09:00:00+09:00~, prev-7d)`,
    EXIT_PARAM_ERROR,
  );
}

/** 한쪽 경계를 서버에 보낼 ISO8601 로 확정한다. 날짜만 주면 `time` 으로 늘린다. */
function normalizeBound(
  bound: string,
  time: DayTime,
  option: DateFilterOption,
  value: string,
): string {
  if (isDateOnlyForm(bound)) {
    const date = parseLocalDate(bound);
    if (date == null) throw paramError(option, value, `달력에 없는 날짜입니다: ${bound}`);
    return expandLocalDate(date, time);
  }
  if (parseIsoInstant(bound) == null) {
    throw paramError(option, value, `YYYY-MM-DD 나 offset 이 붙은 ISO8601 이 아닙니다: ${bound}`);
  }
  return bound;
}

/**
 * 사용자가 준 기간을 서버가 받는 형태로 바꾼다.
 *
 * 서버는 날짜만 준 범위(`2026-09-01~2026-09-30`)와 끝만 준 범위(`~B`)와
 * 시작과 끝이 같은 범위를 400 으로 거절한다(실측). 앞의 둘은 받는 형태로 바꿔 보내고,
 * 시작이 끝과 같거나 뒤인 범위는 여기서 거부한다. 시작만 준 `A~` 는 문서에 없는 형태라 끝을 채운다.
 */
export function resolveDateFilter(value: string, option: DateFilterOption): string {
  if (PREV_DAYS.test(value)) return value;

  const parts = value.split("~");
  if (parts.length !== 2) {
    throw paramError(option, value, "A~B, A~, ~B, prev-<N>d(N 은 1 이상) 중 하나로 주세요");
  }
  const [rawStart, rawEnd] = parts as [string, string];
  if (rawStart === "" && rawEnd === "") {
    throw paramError(option, value, "시작과 끝 중 하나는 있어야 합니다");
  }

  const start = rawStart === "" ? null : normalizeBound(rawStart, DAY_START, option, value);
  const end = rawEnd === "" ? null : normalizeBound(rawEnd, DAY_END, option, value);

  // 빈 쪽을 채운 뒤에 견준다. `~1969-12-31` 과 `3000-01-01T00:00:00Z~` 도 서버에는 뒤집힌 범위로 나간다.
  const from = start ?? OPEN_START;
  const to = end ?? OPEN_END;
  if (Date.parse(from) >= Date.parse(to)) {
    throw new DoorayCliError(
      `--${option} 의 시작이 끝과 같거나 뒤입니다: ${from} ~ ${to}`,
      EXIT_PARAM_ERROR,
    );
  }
  return `${from}~${to}`;
}
