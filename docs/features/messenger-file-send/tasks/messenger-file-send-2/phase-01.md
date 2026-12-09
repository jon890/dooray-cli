# Phase 01. 스레드에 파일 보내기

**Execution profile**: standard

## 목표

`thread-send --file` 이 저장한 웹 세션으로 대화방 글, 스레드 첫 글, 스레드 파일을 순서대로 보내고, 중간에 실패하면 스레드 채널 id 와 남은 파일 예시를 알린다.

**범위 외**: `messenger channels` 의 주소 칸과 `--with-url`. 파일 없는 `thread-send` 의 편집기, 공개 API, 출력. `send` 와 `channel-send` 의 기존 파일 전송 문구.

## 컨텍스트

PR1 커밋 `6ad9536` 이 `src/commands/messenger/send-files.ts` 의 `sendMessengerFiles` 에 파일 검증, 세션 선택, 일부 실패 문구, 출력 순서를 모아 두었다. 이 phase 는 그 함수의 문구를 바꾸지 않고, 같은 파일의 비공개 읽기와 세션 생성을 스레드 분기가 다시 쓴다.

파일 없는 `thread-send` 는 `src/commands/messenger/thread-send.ts` 가 공개 API 클라이언트와 `openInEditor` 를 쓴다. `--file` 이 있으면 그 경로로 들어가지 않는다.

웹 스레드 열기는 `src/api/messenger/web.ts` 의 비공개 `openThread` 다. `createChannelThread` 와 `createLogThread` 는 마지막 메시지만 돌려주므로, 명령이 부모 글과 스레드 첫 글과 파일을 각각 기록하려면 스레드 채널 id 만 돌려주는 메서드가 필요하다. 실측 경로는 `docs/api/web-endpoints/messenger.md` 의 "파일 보내기와 대화방 주소" 와 "경로와 쿼리" 표다.

`resolveMessengerChannel` 은 15자리 이상 숫자를 조회 없이 통과시킨다. 그 외에는 `getMessengerChannels` 의 제목으로 찾는다. 웹 클라이언트도 그 메서드를 갖고, 파일 분기는 웹 클라이언트만 넘긴다.

최근 메신저 커밋 가운데 이 파일이 겹치는 것은 `6ad9536` 하나다. 그 커밋의 `sendMessengerFiles` 동작이 최종 상태이고, 이 phase 는 호출부를 추가할 뿐 그 함수의 출력을 바꾸지 않는다.

**요구사항**: REQ2, REQ4, REQ6, REQ7, REQ9, REQ12

**근거 문서**: `docs/features/messenger-file-send/spec.md`, `docs/features/messenger-file-send/design.md`, `docs/api/web-endpoints/messenger.md`

## 의도 메모

- 대화방 글은 `readBodyInputOrNull` 이 읽는 `--body` 또는 `--body-file` 이다. 스펙 문장은 `--body` 만 적지만, 같은 입력의 파일 형태를 빠뜨리면 대화방 글이 있는데도 종료 코드 3 이 된다.
- `--log` 일 때 스레드 첫 글은 `--body` 또는 `--body-file` 이다. `--thread-body` 는 지금처럼 무시하고 경고한다. `--log` 가 없으면 스레드 첫 글은 `--thread-body` 또는 `--thread-body-file` 이다.
- 이 호출이 보내지 않은 기존 로그는 `--json` 배열에 넣지 않는다. `--log` 분기의 배열은 스레드 첫 글(있을 때)과 파일뿐이다.
- 스레드 채널 id 를 만들기 전에 실패하면 `channel-send` 예시를 만들지 않는다. 없는 id 로 남은 파일을 보내라고 안내하지 않기 위해서다.
- 검증 절에 실제 Dooray 발송을 넣지 않는다. 실측은 인수 검증 계획의 코디네이터 행이다.
- `docs/pitfalls/plan/live-send-in-phase-verification.md` 를 따른다.

## 작업 항목

### 1. `src/api/messenger/types.ts` 와 `src/api/messenger/web.ts`

`MessengerWebFileClient` 에 `openMessengerThread(channelId: string, logId: string): Promise<string>` 를 더한다. 구현은 기존 `openThread` 를 그대로 호출한다. `createChannelThread` 와 `createLogThread` 의 반환 모양은 바꾸지 않는다.

### 2. `src/commands/messenger/send-files.ts` 의 `sendThreadFiles`

같은 파일에 `sendThreadFiles` 를 추가한다. `sendMessengerFiles` 의 시그니처와 실패 문구는 유지한다.

순서는 아래와 같다.

1. `options.file` 을 모두 읽어 검증한다. 실패하면 설정 조회와 HTTP 를 하지 않는다.
2. `--log` 가 없으면 대화방 글을 읽는다. 옵션 자체가 없으면 종료 코드 3, 메시지 `스레드를 달 대화방 글이 없습니다. --log 또는 --body 나 --body-file 을 지정하세요.` 공백만 있으면 기존 문구 `빈 메시지는 전송할 수 없습니다.` 와 종료 코드 3. 둘 다 요청 전에 끝낸다.
3. 스레드 첫 글을 읽는다. 옵션이 없거나 공백만 있으면 그 메시지는 보내지 않는다. 이 경우에는 종료 코드 3 이 아니다.
4. 그 다음에 웹 클라이언트를 만든다. 세션이 없으면 종료 코드 3 과 `dooray config set session-cookie -`. 웹 주소를 정할 수 없으면 종료 코드 4 와 `dooray setup`. 여기까지 전송 요청은 없다.
5. `resolveChannel` 로 부모 대화방을 정한다.
6. `--log` 가 없으면 `sendChannelMessage` 로 대화방 글을 보내고 그 로그 id 로 `openMessengerThread` 를 호출한다. `--log` 가 있으면 그 로그 id 로 바로 `openMessengerThread` 를 호출한다.
7. 스레드 첫 글이 있으면 스레드 채널에 `sendChannelMessage` 로 보낸다.
8. 파일을 입력 순서대로 `sendMessengerFile` 로 스레드 채널에 보낸다. 한 건이 실패하면 다음 파일은 보내지 않는다.

실패 문구는 전송을 시작한 뒤에만 붙인다. 검증과 세션 오류는 기존 예외를 그대로 던진다.

```text
보낸 메시지 log-id: <보낸 id 를 ", " 로 잇거나 없음>
보내지 못한 파일: <실패 지점부터 남은 파일 basename 을 JSON 문자열로 만들어 ", " 로 잇는다>
스레드 채널 id: <id 또는 없음>
남은 파일: dooray messenger channel-send --channel <스레드 채널 id> --file <첫째 남은 원본 경로의 JSON 문자열> --file <다음 남은 원본 경로의 JSON 문자열>
<원래 오류 메시지>
```

`보내지 못한 파일` 은 `sendMessengerFiles` 와 같이 실패 지점부터 남은 파일의 basename 이다. `남은 파일:` 은 그 파일의 원래 경로마다 `--file` 을 한 번씩 붙인다. 파일이 둘이면 `--file` 도 둘이다. 스레드 채널 id 가 없으면 `남은 파일:` 줄은 생략한다. 세션이 중간에 만료되면 위 내역 뒤에 `파일을 보내려면 브라우저에서 SESSION 쿠키를 꺼내 dooray config set session-cookie - 로 저장하세요.` 를 붙이고 종료 코드 3 으로 던진다. 그 외 종료 코드는 원래 오류를 따른다. stdout 에는 성공 전에 아무것도 쓰지 않는다. 파일 분기는 스피너를 쓰지 않는다.

성공 출력은 `--json` 이면 이 호출이 보낸 `MessengerSentMessage` 배열이다. 파일 원소만 `file` 을 가진다. `--quiet` 은 스레드 채널 id 한 줄이다. 그 외에는 메시지마다 `메시지를 전송했습니다 (log-id: ...)` 한 줄이다.

### 3. `src/commands/messenger/thread-send.ts`

`--file` 옵션과 `messengerFileHelp` 를 도움말에 넣는다. 그 뒤에 `파일을 보내려면 브라우저에서 SESSION 쿠키를 꺼내 dooray config set session-cookie - 로 저장하세요.` 를 붙인다. `messengerFileHelp` 에는 그 명령이 없다. 예시는 `dooray messenger thread-send --channel "배포알림" --body "배포" --file ./report.html` 이다. `--file` 이 있으면 편집기를 열지 않고 `sendThreadFiles` 만 호출한 뒤 반환한다. 옵션 충돌 검사와 `--channel` 필수 검사는 그 앞이다.

### 4. `skills/dooray-cli/references/messenger.md`

"대화방에 파일 보내기" 에 `thread-send` 를 넣는다. 순서는 대화방 글, 스레드 첫 글, 스레드 파일이다. `--log` 도 `--body` 도 `--body-file` 도 없으면 요청 없이 종료 코드 3 이다. `--quiet` 은 스레드 채널 id 한 줄이다. 중간에 실패하면 stderr 의 `channel-send --channel` 예시로 남은 파일을 스레드에 보낸다고 적는다. 공식 API 문서에 없는 경로라는 문장과 웹 세션 문장은 유지한다.

### 5. 테스트

`src/api/messenger/web.test.ts` 에 `openMessengerThread` 가 `thread-channels` 로 스레드 채널 id 를 돌려주는지 추가한다.

`src/commands/messenger/send-files.test.ts` 에 한국어 시나리오 이름으로 아래를 추가한다.

- `--body`, `--thread-body`, 파일 둘을 주면 요청 순서가 대화방 글, `members/me`, `thread-channels`, 스레드 첫 글, 파일, 파일이고 `--json` 배열이 그 순서로 `id` 와 `channelId` 를 가진다. 파일 원소만 `file` 을 가진다. 공개 경로 `threads/create-and-send` 와 `Authorization` 헤더는 없다. 편집기는 열리지 않는다.
- `--thread-body` 없이 `--body` 와 파일만 주면 스레드 첫 글 요청이 없고 배열은 대화방 글과 파일이다.
- `--log` 와 `--body` 와 파일을 주면 부모 대화방에 글을 보내지 않고, 그 로그로 연 스레드 채널에 첫 글과 파일을 보낸다. `--quiet` 은 스레드 채널 id 한 줄이다.
- `--log` 와 `--file` 만 주면 스레드에는 파일만 있고 편집기는 열리지 않는다.
- `--file` 만 주면 종료 코드 3 이고 `fetch` 와 설정 조회와 편집기가 없다.
- `--body-file` 과 `--file` 은 대화방 글로 인정한다.
- 없는 경로가 있으면 요청 0건, 종료 코드 3.
- 세션이 없으면 종료 코드 3 과 `dooray config set session-cookie -`, 요청 0건. `tenantName` 이 `example` 이면 종료 코드 4 와 `dooray setup`, 요청 0건.
- 두 번째 파일 업로드가 HTTP 413 이면 세 번째 파일 요청은 없고 stdout 은 비어 있다. 예외 메시지에 보낸 log-id, 둘째와 셋째 basename, 스레드 채널 id 가 있다. `남은 파일:` 예시에는 둘째와 셋째의 원래 경로가 각각 `--file` 로 들어 있다.
- 스레드를 연 뒤 업로드가 HTTP 401 이면 같은 내역 뒤에 세션 저장 안내가 있고 종료 코드는 3 이다.
- `thread-channels` 가 실패하면 파일 업로드는 없고 메시지에 부모 log-id 와 `스레드 채널 id: 없음` 이 있으며 `channel-send` 는 없다.
- `--file` 이 없는 `thread-send` 는 편집기를 열고 공개 API `threads/create-and-send` 를 쓰며 `--json` 은 배열이 아니다.
- `thread-send --help` 에 `--file`, `session-cookie`, 공식 API 문서에 없는 경로라는 안내가 있다.

## 검증

```bash
pnpm vitest run src/api/messenger/web.test.ts src/commands/messenger/send-files.test.ts
pnpm tsc --noEmit
node scripts/check-public-refs.mjs
```

기대값은 세 명령 모두 종료 코드 0 이다. `check-public-refs` 는 이 phase 가 `skills/dooray-cli/references/messenger.md` 를 고치기 때문이다.

## 변경 파일

| 파일 | 변경 |
| --- | --- |
| `src/api/messenger/types.ts` | 수정 |
| `src/api/messenger/web.ts` | 수정 |
| `src/api/messenger/web.test.ts` | 수정 |
| `src/commands/messenger/send-files.ts` | 수정 |
| `src/commands/messenger/send-files.test.ts` | 수정 |
| `src/commands/messenger/thread-send.ts` | 수정 |
| `skills/dooray-cli/references/messenger.md` | 수정 |
