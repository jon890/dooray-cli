# 스트림 메일 색인 조회 기술 설계

스펙: [spec.md](spec.md)

## 요구사항 연결

| ID | 해결 방법 |
| --- | --- |
| REQ1 | 웹 구현에 메일 카드만 읽는 페이지 조회를 더하고, 새 명령이 커서를 넘기며 도착 시각이 시작 시각 이후인 메일만 모은다 |
| REQ2 | 웹 HTTP 계층이 큰 정수를 문자열로 읽는 기존 파서(`parseJsonPreservingLargeIntegers`)를 그대로 쓰고, 메일 ID 는 `identifier()` 로 문자열만 받는다 |
| REQ3 | 명령이 `createdAt` 을 초 단위와 콜론 있는 오프셋 모양으로 맞춘다. 받는 입력은 `YYYY-MM-DDTHH:mm:ss`, 선택 소수 초, `Z` 또는 `+09:00`, `+0900` 꼴 오프셋이다. 소수 초는 버린다(IMAP `date` 와 문자열 그대로 비교되게). 오프셋이 없거나 숫자 epoch 이면 읽을 수 없는 시각으로 본다. 날짜만 있는 값과 숫자를 받는 기존 `date()` 는 재사용하지 않는다 |
| REQ4 | 모으는 함수가 다 읽지 못한 경우를 모두 `DoorayCliError` 로 던진다. 명령은 결과를 다 모은 뒤에만 stdout 에 쓴다 |
| REQ5 | `stream list` 의 파일(`list.ts`, `feed.ts`)과 웹 `getStreams` 를 고치지 않는다. 새 코드는 `feed.ts` 의 공개 상수와 `cursorToMs`, `list.ts` 의 `resolveSinceMs` 만 가져다 쓴다 |
| REQ6 | 명령이 설정을 읽기 전에 시작 시각을 풀고 14×24시간 경계를 검사한다. 지금 시각은 한 번만 읽어 `resolveSinceMs(value, now)` 와 경계 검사에 같이 쓴다. 그래야 `prev-14d` 가 정확히 경계에 놓여 통과한다 |
| REQ7 | `web-support/stream.ts` 의 웹 전용 목록에 넣고 `runWebOnlyCommand` 로 실행한다. 쿠키 확인과 종료 코드 3 안내는 그 함수가 맡는다 |
| REQ8 | 메일 카드의 `createdAt` 이 문자열이 아니거나 모양이 맞지 않으면 종료 코드 1 로 끝낸다 |

## 책임과 경계

- `src/api/stream/web.ts` 가 웹 응답(`/v2/wapi/streams`)을 읽고 메일 카드 한 장을 `{id, createdAt, subject, folder}` 로 바꾼다. 웹 응답 모양을 아는 곳은 여기 하나다.
- `src/api/stream/types.ts` 의 `StreamClient` 에 선택 메서드 `getMailIndexPage?` 를 더한다. 공개 API 구현은 이 메서드를 두지 않는다. `MemberClient` 의 선택 메서드 `getMemberNameFromList?` 와 같은 방식이다. 메서드가 없는 클라이언트를 받으면 모으는 함수가 종료 코드 1 로 던진다(명령이 늘 웹 클라이언트를 만들므로 방어용이다).
- `src/commands/stream/mail-feed.ts` 가 페이지를 넘기는 규칙(끝 판단, 시작 시각 필터, 중복 제거, 실패 판단)과 도착 시각 모양 맞추기를 맡는다. `feed.ts` 와 같은 자리이고, `stream list` 의 규칙과 섞지 않으려고 파일을 나눈다.
- `src/commands/stream/mail-index.ts` 가 옵션 검사, 인증 방식 검사, 출력을 맡고 `src/commands/stream/index.ts` 가 이 명령을 등록한다. 표 출력에서 결과가 없으면 `조건에 맞는 메일이 없습니다.` 를 낸다.
- `src/commands/web-support/stream.ts` 에 `stream mail-index` 를 더해 웹 방식의 명령 검사를 통과시킨다.
- 문서: `docs/guide/setup.md` 의 웹 지원 표(`src/commands/web-support.test.ts` 가 지원 목록과 대조한다)와 API 키 방식 설명, `skills/dooray-cli/SKILL.md` 의 활동 피드 표, `docs/api/web-endpoints/stream.md` 의 `mailMap` 필드와 메일 색인 조회 절을 고친다.

의존 방향은 기존 규칙(`docs/code-architecture.md` "의존 규칙")을 그대로 따른다. 새 계층이나 영역은 없다.

## 인터페이스와 데이터

웹 경로와 응답 모양의 원본은 [stream 웹 경로 실측](../../api/web-endpoints/stream.md)이다.

```ts
// src/api/stream/types.ts
interface MailIndexEntry { id: string; createdAt?: string; subject: string; folder: { id: string; name: string } }
interface MailIndexPage { cards: number; mails: MailIndexEntry[]; cursor?: string }
interface StreamClient {
  getStreams(...): ...;
  getMailIndexPage?(params: { size: number; before?: string }): Promise<MailIndexPage>;
}
```

- 요청은 `services=mail`, `size`, `before` 다(스펙 DECISION8). `size` 는 공식 최댓값 200 이다. `read` 는 보내지 않는다(스펙 DECISION18).
- `cards` 는 메일이 아닌 카드까지 센 원본 카드 수다. 끝 판단(카드가 없는 페이지)에 쓴다.
- `createdAt` 은 `mailMap[id].createdAt` 이 문자열이면 그대로, 아니면 비운다. 모양 검사는 명령 쪽이 한다.
- `subject`, `folder.name` 이 문자열이 아니면 빈 문자열이다. `folder.id` 는 `folderId` 를 문자열로 바꾸고, 없으면 빈 문자열이다(스펙 DECISION15 를 메일함 ID 에도 같게 적용).
- 메일 카드의 `mail.id` 가 없거나 `mailMap` 에 그 ID 가 없으면 기존 `invalidResponse()` 로 종료 코드 1 이다.
- `cursor` 는 `references.nextTimestamp` 를 문자열로 옮긴 값이다.

명령 출력의 JSON 원소는 스펙 DECISION2 의 `{id, createdAt, subject, folder: {id, name}}` 이다.

## 실패와 일관성

모으는 함수 `fetchMailIndex(client, sinceMs)` 의 판단 순서는 아래와 같다. 페이지 상한과 시작 시각 여유는 `feed.ts` 의 `MAX_PAGES`, `SINCE_STOP_MARGIN_MS` 를 쓴다.

1. 카드가 없는 페이지면 끝까지 읽은 것이다.
2. 메일마다 도착 시각을 맞춘다. 실패하면 종료 코드 1 이다. 도착 시각이 시작 시각 이상이고 처음 보는 ID 면 남긴다(스펙 DECISION12, DECISION17).
3. 커서가 없거나 `cursorToMs` 로 읽을 수 없으면 종료 코드 1 이다(스펙 DECISION14).
4. 커서가 시작 시각보다 여유 이상 앞서면 끝까지 읽은 것이다.
5. 커서가 직전 커서와 같거나 이미 본 커서면 종료 코드 1 이다.
6. 페이지 상한에 닿으면 종료 코드 1 이다.

인증 실패(2), 호출 한도 초과(6), 통신 오류(1)는 웹 HTTP 계층이 이미 그 종료 코드의 `DoorayCliError` 로 던진다. 명령은 이를 잡지 않는다.
결과는 메모리에 다 모은 뒤 한 번에 쓰므로 실패하면 stdout 에 아무것도 나가지 않는다. 진행 표시는 stderr 의 스피너다.
쓰기 호출이 없어 재시도와 부분 반영 문제가 없다.

## 검증 전략

- 단위 테스트(`src/api/stream/web.test.ts` 에 더함): 메일 카드 변환, 19자리 ID 문자열 보존, 메일이 아닌 카드 건너뛰기, 맵에 없는 메일의 실패, 요청 쿼리.
- 단위 테스트(`src/commands/stream/mail-index.test.ts` 새 파일): 페이지 넘기기와 끝 판단, 시작 시각 경계, 중복 제거, 도착 시각 모양, 실패 경우마다의 종료 코드와 빈 stdout, 14일 경계, API 키 방식의 쿠키 있음과 없음, 표와 `--quiet` 출력. 가짜 클라이언트와 가짜 설정만 쓴다.
- REQ5 는 `src/commands/stream/list.test.ts` 를 고치지 않고 `pnpm test` 가 통과하는지로 본다.
- 실제 응답 모양은 웹 방식의 읽기 전용 실측(`stream mail-index --since prev-1d --json`)으로 한 번 확인한다.
  실측할 때 페이지마다 `nextTimestamp` 와 그 페이지에서 가장 이른 `createdAt` 을 비교해, 여유 60초가 메일 도착 시각에도 충분한지 본다. 여유의 근거(ADR-078 의 29초)는 공개 API 의 섞인 원소로 잰 값이기 때문이다.
  `prev-13d` 처럼 넓은 범위에서 서버의 2주 끝이 빈 페이지로 오는지도 함께 본다. 카드가 있는데 커서가 없는 페이지로 오면 넓은 범위 조회가 늘 실패한다.
- 19자리 ID 보존 테스트는 따옴표 없는 19자리 숫자가 든 JSON 원문으로 응답한다. JS 객체에는 그 값을 정확히 담을 수 없다.

## 결정

| ID | 결정 | 답 | 누가 | 근거 |
| --- | --- | --- | --- | --- |
| DECISION1 | 웹 조회를 둘 자리 | 기존 `getStreams` 를 고치지 않고 `StreamClient` 에 선택 메서드를 더한다 | 작성자 | `getStreams` 는 공개 API 모양으로 바꾸며 도착 시각을 버린다. 고치면 `stream list` 출력에 영향이 간다(스펙 REQ5) |
| DECISION2 | 페이지 넘기기 코드 | `feed.ts` 의 `fetchStreams` 를 쓰지 않고 `mail-feed.ts` 에 새로 둔다. 상수와 커서 해석만 가져온다 | 작성자 | `fetchStreams` 는 상한에서 경고만 내고 성공하며, 커서가 없으면 끝으로 본다. 스펙 DECISION5, DECISION14 와 규칙이 반대라 옵션으로 섞으면 `stream list` 에 분기가 생긴다 |
| DECISION3 | 웹 전용 실행 방식 | `runWebOnlyCommand` 로 실행한다. 웹 방식의 세션 만료는 지금처럼 종료 코드 2 로 둔다(`sessionErrorInWebMode` 를 켜지 않는다) | 작성자 | 스펙 DECISION4 가 2026-12-11 에 웹 전용 명령 방식으로 바뀌었다. 같은 장치를 쓰면 쿠키 확인과 안내, `doctor` 표시가 다른 웹 전용 명령과 같아진다 |
| DECISION4 | 메일함 ID 가 없을 때 | 빈 문자열로 낸다 | 작성자 | 짝짓기에 쓰지 않는 칸이라 스펙 DECISION15 의 제목, 메일함 이름과 같게 둔다 |
| DECISION5 | 시작 시각 비교에 쓰는 값 | 서버가 준 원래 시각(소수 초 포함)으로 비교하고, 출력만 초 단위로 맞춘다 | 작성자 | 스펙 DECISION12 의 밀리초 비교를 지킨다 |
