# 캘린더 공개 API 의 동작

공식 문서와 다르거나 문서에 없는 동작의 실측 기록이다. 웹 방식은 [calendar 웹 경로 실측](web-endpoints/calendar.md)에 있다.

## 조회

### 공식 문서가 정한 것

- 일정 목록 `GET /calendar/v1/calendars/*/events` 의 `*` 자리에는 calendar-id 를 넣을 수 없고 `*` 만 된다.
- `timeMin`, `timeMax` 는 필수다. `timeMin` 은 그 시각 이후(포함), `timeMax` 는 그 시각 미만이다.
- 절 표제는 「일정(이벤트) 목록 api(최대 1년치)」 다.

### 실측

- 한 번에 조회할 수 있는 기간은 1년이 아니라 50일이다. `2026-01-01T00:00+09:00` 부터 50일째 `23:59:59` 까지는 통과하고 51일째 `00:00` 부터 HTTP 400 `USER_INVALID_EXCEED_MAXIMUM_PERIOD` 가 온다. 1월, 2월, 3월 중순에서 시작해도 같았다. 날짜 단위로 판정하는 것으로 보인다.
- `timeMax` 의 「미만」 은 일반 일정에만 맞는다. `timeMax=2026-09-22T00:00:00+09:00` 이면 09-22 00:00 에 시작하는 일반 일정은 빠지는데 `startedAt` 이 `2026-09-22+09:00` 인 종일 일정은 포함된다. `2026-09-21T23:59:59+09:00` 이면 둘 다 빠진다.
- 종일 일정은 시각 없이 `startedAt: 2026-09-18+09:00`, `endedAt: 2026-09-19+09:00` 꼴이다. `endedAt` 은 그 날을 포함하지 않는다. 이 일정은 09-18 조회에만 잡히고 09-17, 09-19 조회에는 잡히지 않았다. 마지막 날은 `endedAt - 1일` 이다.
- 목록은 참석자를 주지 않는다. `users` 는 빈 객체 `{}` 이고 `calendar` 는 `{ id, name }` 뿐이다.
- 목록의 `me` 는 내가 참여자일 때만 `userType`(`from`, `to`, `cc`)과 `status`(`accepted`, `declined`, `tentative`, `not_confirmed`)를 준다. 그 밖에는 `{ type, member: { organizationMemberId } }` 뿐이다. 확인한 89건 중 87건이 후자였다. 참여 여부는 상세 조회 없이 목록으로 답한다.
- 상세의 `users.from` 은 객체, `to`, `cc` 는 배열이고 항목은 `{ type, status, member: { organizationMemberId, name, emailAddress } }` 다. `body` 는 `{ mimeType, content }` 다.
- 상세는 calendarId 자리에 `*` 를 받지 않는다(`SERVER_GENERAL_ERROR`).
- 캘린더의 `me` 는 불린이 아니라 객체 `{ default, color, listed, checked, role, order }` 다. `role` 은 `owner`, `view`, `read_write`, `all` 이 왔다.
- `size`, `page` 는 무시된다. 페이징 수단이 없다.
- 날짜 형식을 검증하지 않는다. `timeMin=2026-09-20` 처럼 offset 이 없는 값에는 500 서버 오류가 온다.

## 쓰기

### 공식 문서가 정한 것

- 생성(`POST`)과 수정(`PUT`)은 같은 본문을 받는다. `subject`, `body{mimeType, content}`, `startedAt`, `endedAt`, `wholeDayFlag`, `location`, `users{to, cc}`, `recurrenceRule`, `personalSettings{alarms, busy, class}` 다.
- 종일 일정의 `startedAt`, `endedAt` 은 `2015-09-08+09:00` 처럼 시각 없이 쓴다.
- `users` 항목은 `member{organizationMemberId}` 와 `emailUser{emailAddress, name}` 두 종류다.
- 수정은 빈 값이 아닌 필드만 반영한다. 반복 일정의 범위를 고르는 파라미터는 없다.
- 생성 응답은 `result{id}`, 수정과 삭제 응답은 `result: null` 이다.
- 삭제는 `POST .../events/{event-id}/delete` 이고 `deleteType` 은 `this`, `wholeFromThis`, `whole` 이다. 반복 일정의 한 회차는 `<eventId>-20240228T013000Z` 형태 id 를 경로에 넣는다.
- `recurrenceRule.until` 은 `datetime` 이라고만 적혀 있고 예시가 없다.
- 알림 `trigger` 는 RFC 2445 형식(`TRIGGER:-PT10M`), `action` 은 `mail`, `app` 이다.

### 실측 (날짜가 없는 항목은 2026-10-19, 개인 캘린더)

- 생성은 `users` 와 `body` 키가 둘 다 있어야 한다. 하나라도 빠지면 500 이다. `users: {}`, `content: ""`, 공백 한 칸 본문은 통과했다. 수정은 제목만 보내도 통과한다.
- 수정의 `users` 는 통째로 바뀐다. to 에 나만 있던 일정에 `users: { cc: [나] }` 만 보내자 to 가 비었다.
- 같은 사람을 `to` 와 `cc` 에 함께 넣으면 `cc` 에서 빠진다. 초대가 나가지 않게 본인으로만 확인했다.
- 회차 id 로 `PUT` 하면 그 회차만이 아니라 이후 회차가 모두 바뀐다. 같은 회차 id 의 상세 조회와 `this` 삭제는 그 회차에만 적용됐다.
- `bymonthday` 는 쉼표 목록을 받는다. `monthly` + `byday TH` + `bymonthday 18,19,20,21,22,23,24` 가 매월 18-24일 사이의 목요일로 전개됐다.
- 날짜만 준 `until` 을 `23:59:59+지역 offset` 으로 넓힌 값이 그대로 저장되고 마지막 날 회차가 포함된다.
- 본문 `mimeType` 은 보낸 값대로 저장된다. `text/x-markdown`, `text/html` 둘 다 받았고 웹은 `**굵게**` 를 두 형식 모두에서 굵게 그렸다.
- `--alarm 10m` 은 웹에서 「앱 10분 전」, `--private` 는 「비공개」 로 보였다. 상세 응답에는 `personalSettings` 가 없어 API 로는 확인할 수 없다.
- `personalSettings` 를 보내지 않으면 캘린더 기본 알림이 붙는다. 알림 없이 만든 종일 일정에 「앱·메일 하루 전 12시」 가 걸려 있었다.
- 일반 일정을 종일로 바꾸면 알림이 지워진다. 제목만, 시각만, 참석자만 고친 일정은 알림과 수락 상태가 남았다.
- 수정의 `personalSettings` 는 통째로 바뀐다. 비공개에 10분 전 알림이 있는 일정에서 `--alarm 30m` 만 보내자 공개가 됐고, `--private` 만 보내자 알림이 사라졌다. 제목만 고치면 둘 다 남았다.
- 수정의 `recurrenceRule` 도 통째로 바뀐다(2026-10-20). `monthly`, 간격 2, `byday TH`, `bymonthday 18,...,24`, `until 2027-06-30` 에 `{ frequency: monthly, interval: 1, until: 2027-08-31 }` 을 보내자 간격 1, `byday`, `bymonthday` 빈 값이 됐다.
- 상세의 `recurrenceRule` 에는 `count`, `bysetpos`, `wkst` 도 있고 없는 값은 `null` 이다.
- 반복이 아닌 일정의 상세에는 `recurrenceRule` 키가 없다(2026-10-23). 10월 일정 66건 중 `recurrenceType` 이 `none` 인 44건에서 캘린더 두 곳의 일정을 하나씩 조회했고 둘 다 키가 없었다.
- 반복 일정의 원본 id 에 `deleteType: this` 를 주면 반복 전체가 지워진다(2026-10-20). 주간 5회차 일정이 모두 사라지고 원본 id 상세 조회가 404 였다. 회차 id 에 `this` 는 그 회차만 지운다.
- 종일 일정 `--start 2026-10-21` 은 `startedAt 2026-10-21+09:00`, `endedAt 2026-10-22+09:00` 으로 저장되고 10-21 조회에만 잡혔다.
- 조직 멤버 이름 검색 `GET /common/v1/members?name=` 은 부분일치다. 성 두 글자나 이름 가운데 두 글자로도 걸린다. 공식 문서는 `size` 최댓값 100, `totalCount` 는 조건에 맞는 전체 건수라고 적는다(2026-10-22 확인).

### 확인하지 못한 것

- 권한이 `view` 인 캘린더에 쓸 때의 응답.
- 반복 규칙의 `timezoneName`(실행 장비의 시간대)이 `--start` 의 offset 과 다른 시간대일 때. `byday` 가 다른 요일로 풀릴 수 있다. offset 에서 IANA 이름을 역산할 수 없어 그대로 둔다.
- 남이 주최한 일정에서 `users` 를 바꿀 때 주최자가 유지되는지. 수정 요청에는 `users.from` 을 싣지 않는다. 본인이 주최한 일정에서는 유지됐다.
- 장비와 시간대가 다른 일정에서 서버가 `until` 의 offset 을 따라 마지막 날 회차를 넣는지.
- 구독 캘린더 같은 다른 종류에서도 반복이 아닌 일정에 `recurrenceRule` 키가 없는지. 필드가 모두 `null` 인 객체가 오면 삭제는 지우지 않고 멈추는 쪽으로 틀린다.
