# Phase 02. 대화방 목록에 웹 주소 붙이기

**Execution profile**: standard

## 목표

`messenger channels` 표에 대화방 웹 주소를 넣고, `--json --with-url` 에만 같은 주소를 `webUrl` 로 더한다.

**범위 외**: 파일 전송. 스레드를 여는 주소. `dooray.com` 고정. `--json` 기본 응답에 주소를 항상 넣는 것.

## 컨텍스트

주소 형식은 `docs/features/messenger-file-send/spec.md` 의 DECISION10, DECISION15, DECISION16 이다. 호스트는 `src/config/web-auth.ts` 의 `resolveWebBaseUrl` 이 정한다. 입력은 설정의 `baseUrl` 과 `tenantName` 이고, 반환은 `https://<tenant>.<클라우드 호스트>` 이다. `api.` 접두만 테넌트 이름으로 바뀐다. 테넌트가 없거나 `example` 이거나 `baseUrl` 이 `src/config/types.ts` 의 `API_ENDPOINTS` 가 아니면 종료 코드 4 와 `dooray setup` 문구를 던진다.

표는 `src/commands/messenger/channels.ts` 가 `printTable` 로 낸다. 현재 머리글은 `이름`, `종류`, `수정 시각`, `id` 다. `src/formatters/table.ts` 의 `truncate` 는 이 표가 쓰지 않는다. 주소 칸에도 쓰지 않는다.

`src/commands/messenger/channels.test.ts` 의 기본 설정은 `baseUrl: https://example.dooray.com` 이고 테넌트가 없다. 이 값으로는 웹 주소를 정할 수 없다. 기존 stderr 단언의 정확한 일치는 `--json` 또는 `--quiet` 이다. 그 두 출력은 주소를 정하지 않아 단언을 유지한다. 표 모드는 주소를 정하지 못하면 칸을 비우고 stderr 에 안내 한 줄을 더한다. 기존 표 테스트는 stderr 를 정확한 문자열로 보지 않는다.

주소 테스트는 이 파일에 추가한다. 목, `tableRow`, `run` 이 여기만 있다. 새 파일로 나누면 그 설정을 복제한다. 이번 PR 에서 테스트 파일을 쪼개지 않는다.

**요구사항**: REQ10, REQ11, REQ12

**근거 문서**: `docs/features/messenger-file-send/spec.md`, `docs/features/messenger-file-send/design.md`, `docs/adr/056-json-enrichment-behind-option.md`

## 의도 메모

- 주소 칸은 표의 마지막 열이다. 기존 테스트의 이름 칸 인덱스 0, 종류 칸 인덱스 1 을 유지한다.
- `--with-url` 은 출력 형식과 상관없이 주소를 정할 수 없으면 목록 요청 전에 종료 코드 4 다. 정할 수 있으면 `--json` 에만 `webUrl` 을 넣고, `--quiet` 은 id 만 낸다.
- 표이면서 `--with-url` 이 없고 주소를 정할 수 없으면 명령을 실패시키지 않는다.
- 참조 문서의 주소 안내는 phase 1 이 고친 파일 보내기 절 뒤에 둔다.
- `docs/pitfalls/plan/live-send-in-phase-verification.md` 를 따른다. 브라우저로 주소를 여는 절차는 인수 검증 계획의 코디네이터 행이다.

## 작업 항목

### 1. `src/commands/messenger/channels.ts`

`--with-url` 옵션을 더한다. 설명은 `--json` 각 대화방에 `webUrl` 을 넣는다 이다.

표 모드이거나 `--with-url` 이면 `getConfigOrThrow` 직후, 목록 요청 전에 `resolveWebBaseUrl` 을 호출한다.

- `--with-url` 이고 예외의 종료 코드가 4 이면 그 예외를 그대로 던진다. `getMessengerChannels` 는 호출하지 않는다.
- 표 모드이고 `--with-url` 이 아니며 종료 코드 4 이면 주소 칸을 빈 문자열로 두고, 예외 메시지를 stderr 에 한 번 쓴다. 목록은 그대로 낸다.
- 그 외 예외는 그대로 던진다.
- `--json` 과 `--quiet` 만 있고 `--with-url` 이 없으면 `resolveWebBaseUrl` 을 호출하지 않는다.

주소는 `<origin>/messenger/popup/<channelId>` 이다. `channelId` 가 없으면 칸과 `webUrl` 은 빈 문자열이다. 표의 칸은 `sanitizeForTerminal` 을 거친다. `truncate` 는 쓰지 않는다.

표 머리글은 `이름`, `종류`, `수정 시각`, `id`, `주소` 다.

`printTable` 이 터미널 너비 때문에 주소를 말줄임하면, 이 명령의 표만 칸 너비를 셀 내용 이상으로 두거나 줄바꿈만 허용해 주소 문자가 빠지지 않게 한다. 다른 명령의 표 기본값은 바꾸지 않는다.

### 2. `skills/dooray-cli/references/messenger.md`

대화방 찾기 절 근처에 주소 절을 추가한다. 표의 주소는 그 대화방의 단독 창이고 `<웹 주소>/messenger/popup/<channelId>` 이다. 호스트는 설정한 클라우드와 테넌트로 정하며 `dooray.com` 으로 고정하지 않는다. 공식 주소가 아니라 바뀔 수 있다고 적는다. `--json` 은 `--with-url` 일 때만 `webUrl` 을 더하고, 없으면 지금 응답과 같다. 주소를 정할 수 없으면 표는 칸을 비우고 `dooray setup` 안내를 한 번 내며, `--with-url` 은 종료 코드 4 다.

### 3. `src/commands/messenger/channels.test.ts`

한국어 시나리오 이름으로 아래를 추가한다. 주소를 정할 수 있는 설정은 `baseUrl: https://api.dooray.com`, `tenantName: my-org` 다. 이 호스트는 공개 저장소 검사의 허용 목록에 있다.

- 표의 각 행에 `https://my-org.dooray.com/messenger/popup/<id>` 가 잘리지 않고 있다. stdout 에 그 문자열이 있고, 그 주소의 일부가 말줄임 `…` 로 바뀌지 않는다.
- `baseUrl: https://api.gov-dooray.com`, `tenantName: public-org` 이면 호스트는 `public-org.gov-dooray.com` 이고 경로는 `/messenger/popup/<id>` 다.
- 기본 설정처럼 주소를 정할 수 없으면 표의 주소 칸은 비고 stderr 에 `dooray setup` 이 한 번 있으며 종료되지 않는다. `--json` 결과에는 `webUrl` 키가 없다.
- `--json --with-url` 은 모든 원소의 `webUrl` 이 표의 주소와 같다.
- `--with-url` 없이 `--json` 한 결과는 주소 필드를 더하기 전과 같다.
- `--with-url` 인데 테넌트를 정할 수 없으면 종료 코드 4, `dooray setup`, 목록 요청 0건, stdout 없음.
- `--quiet --with-url` 이고 주소를 정할 수 있으면 출력은 id 뿐이고 `webUrl` 문장은 없다.
- 참조 문서 `skills/dooray-cli/references/messenger.md` 에 `messenger/popup`, 단독 창, 공식 주소가 아니라는 안내, 바뀔 수 있다는 안내가 있다.

기존 `tableRow(...)[1]` 종류 단언이 주소 칸 때문에 깨지면 테스트 프로세스의 열 수를 늘려 행이 한 줄에 남게 한다. 제품 코드에서 주소를 잘라 맞추지 않는다.

## 검증

```bash
pnpm vitest run src/commands/messenger/channels.test.ts
pnpm tsc --noEmit
node scripts/check-public-refs.mjs
```

기대값은 세 명령 모두 종료 코드 0 이다. `check-public-refs` 는 이 phase 가 `skills/dooray-cli/references/messenger.md` 를 다시 고치기 때문이다.

## 변경 파일

| 파일 | 변경 |
| --- | --- |
| `src/commands/messenger/channels.ts` | 수정 |
| `src/commands/messenger/channels.test.ts` | 수정 |
| `skills/dooray-cli/references/messenger.md` | 수정 |
