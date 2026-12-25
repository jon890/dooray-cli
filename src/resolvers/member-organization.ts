/**
 * 멤버의 소속 회사·부서·직책을 바쁨 시간 조회 응답에서 꺼낸다.
 *
 * `GET /common/v1/members/{member-id}` 와 멤버 검색은 `defaultOrganization.id` 만 주고 부서와 직책이 없다.
 * 그 id 를 이름으로 바꾸는 endpoint 도 공식 문서에 없다. 공식 문서의 Calendar > Busy Hours 응답 예시가 `member` 에
 * `primaryDepartment`, `defaultOrganization.name`, `positionName` 을 싣고 있어 `POST /calendar/v1/fetch-busy-hours` 를 빌려 쓴다.
 * 바쁨 시간 자체는 쓰지 않는다. 문서상 기간이 7일 이상이면 400 이라, 상한과 먼 1분으로 둔다.
 *
 * 2026-10 실측(같은 테넌트의 멤버 약 400명)
 * - 부서는 `{ id: null, name: "<부서 이름>" }` 로 왔다. 문서는 「없으면 id 와 name 이 각각 null」 이라고만 적는다.
 * - `defaultOrganization` 은 `{ id, name }` 이 채워졌고 `id` 는 멤버 상세의 값과 같았다. 계열사 13곳의 직원은 각자의 회사 이름이
 *   왔다. 그래서 일반 출력의 줄 이름이 `회사` 다.
 * - `positionName` 은 문자열이다. 기간은 UTC `Z` 표기도 받는다(문서 예시는 `+09:00`).
 * - 멤버 검색에 나오지 않는 멤버(퇴사자로 보인다) 16명은 500 이 왔다. 멤버 상세는 받아지는데 `--with-org` 는 종료 코드 1 이다.
 *
 * `member get` 의 기본 출력에 항상 붙이지 않는다. 호출이 늘고 옵션을 주지 않은 자동화의 `--json` 응답이 바뀐다.
 */
import type { CalendarClient } from "../api/calendar/types.js";
import type { MemberOrganization } from "@/api/member/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_API_ERROR } from "../utils/exit-codes.js";

/** 조회 기간. 공식 문서의 상한(7일 미만)과 무관하게 최소 폭만 쓴다. */
const WINDOW_MS = 60_000;

export function buildBusyHoursWindow(now: Date): { beginDateTime: string; endDateTime: string } {
  return {
    beginDateTime: now.toISOString(),
    endDateTime: new Date(now.getTime() + WINDOW_MS).toISOString(),
  };
}

export async function fetchMemberOrganization(
  client: CalendarClient,
  memberId: string,
  now: Date = new Date(),
): Promise<MemberOrganization> {
  let res;
  try {
    res = await client.fetchBusyHours({
      organizationMemberIds: [memberId],
      ...buildBusyHoursWindow(now),
    });
  } catch (e) {
    // 인증 오류 같은 종료 코드는 클라이언트가 정한 것을 그대로 둔다.
    const msg = e instanceof Error ? e.message : String(e);
    const exitCode = e instanceof DoorayCliError ? e.exitCode : EXIT_API_ERROR;
    throw new DoorayCliError(`소속 정보를 불러오지 못했습니다: ${msg}`, exitCode, { cause: e });
  }

  const entry = (res.result ?? []).find((r) => String(r.member?.id) === memberId);
  if (!entry) {
    throw new DoorayCliError(
      `소속 정보 응답에 멤버가 없습니다: ${memberId}`,
      EXIT_API_ERROR,
    );
  }

  const { defaultOrganization, primaryDepartment, positionName } = entry.member;
  return {
    defaultOrganization: defaultOrganization ?? null,
    primaryDepartment: primaryDepartment ?? null,
    positionName: positionName ?? null,
  };
}
