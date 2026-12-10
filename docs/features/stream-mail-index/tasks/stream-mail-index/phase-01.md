# Phase 01. stream mail-index 명령

**Execution profile**: standard

## 목표

웹 피드의 메일 항목을 시작 시각부터 끝까지 읽어 메일 ID, 도착 시각, 제목, 메일함을 내는 `dooray stream mail-index` 를 만든다.

**범위 외**: `stream list` 동작 변경, npm 배포.

## 컨텍스트

**요구사항**: REQ1, REQ2, REQ3, REQ4, REQ5, REQ6, REQ7, REQ8

**근거 문서**: `docs/features/stream-mail-index/spec.md`, `docs/features/stream-mail-index/design.md`, `docs/api/web-endpoints/stream.md`

- 웹 카드 변환 패턴은 `src/api/stream/web.ts` 의 `convertStreamCards` 와 `src/api/web/convert.ts` 의 `identifier`, `row`, `rows` 를 따른다.
- 명령의 옵션 검사, 스피너, 출력 패턴은 `src/commands/stream/list.ts` 를 따른다.
- 테스트의 가짜 설정과 클라이언트는 `src/commands/stream/list.test.ts` 의 `vi.mock` 구성을 따른다.

## 의도 메모

- `fetchStreams` 를 옵션으로 넓히지 않는다. 실패 규칙이 반대라 `stream list` 에 분기가 생긴다(설계 DECISION2).
- `runWebOnlyCommand` 를 쓰지 않는다. API 키 방식에서 세션 쿠키로 웹을 부르기 때문이다(설계 DECISION3).

## 작업 항목

### 1. `src/api/stream/types.ts` 와 `src/api/stream/web.ts`

`MailIndexEntry`, `MailIndexPage` 타입과 `StreamClient.getMailIndexPage?` 를 더한다. 웹 구현은 `services=mail` 로 한 페이지를 받아 메일 카드만 변환한다.

### 2. `src/commands/stream/mail-feed.ts`

`normalizeArrivalTime(value)` 와 `fetchMailIndex(client, sinceMs)` 를 둔다. 설계의 "실패와 일관성" 순서를 따른다.

### 3. `src/commands/stream/mail-index.ts` 와 등록

`--since` 필수 옵션, 14일 경계, 인증 방식 검사, 표와 `--json`, `--quiet` 출력. `src/commands/stream/index.ts`, `src/commands/web-support/stream.ts` 에 등록한다.

### 4. 테스트

`src/api/stream/web.test.ts` 에 변환 사례를, `src/commands/stream/mail-index.test.ts` 에 명령 사례를 더한다. 스펙의 인수 조건마다 한 사례 이상이다.

### 5. 명령 참조 문서

`skills/dooray-cli/SKILL.md` 의 stream 표, `docs/api/web-endpoints/stream.md`, `docs/guide/setup.md` 의 웹 지원 표와 API 키 방식 설명에 메일 색인 조회를 더한다.

## 검증

```bash
pnpm tsc --noEmit
pnpm vitest run src/commands/stream src/api/stream
pnpm test
pnpm build
node scripts/check-pii.mjs
node scripts/check-public-refs.mjs
node scripts/check-doc-paths.mjs --strict
pnpm verify:package
```

## 변경 파일

| 파일 | 변경 |
|---|---|
| `src/api/stream/types.ts` | 수정 |
| `src/api/stream/web.ts` | 수정 |
| `src/api/stream/web.test.ts` | 수정 |
| `src/commands/stream/mail-feed.ts` | 신규 |
| `src/commands/stream/mail-index.ts` | 신규 |
| `src/commands/stream/mail-index.test.ts` | 신규 |
| `src/commands/stream/index.ts` | 수정 |
| `src/commands/web-support/stream.ts` | 수정 |
| `skills/dooray-cli/SKILL.md` | 수정 |
| `docs/api/web-endpoints/stream.md` | 수정 |
| `docs/guide/setup.md` | 수정 |
