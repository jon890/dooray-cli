# 스트림 메일 색인 조회 인수 검증 계획

## 인수 검증 계획

| 요구사항 | 준비 조건 | 실행 절차 | 기대 결과 | 실행 환경 | 실행 담당 | 선행 조건 | 시점 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REQ1 | 시작 시각 앞뒤로 도착한 메일이 섞인 가짜 페이지 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | 시작 시각 이후 메일만 모두 나온다 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ1 | 웹 방식 설정 | `node dist/index.js stream mail-index --since prev-1d --json` 읽기 전용 실행 | 메일마다 id, createdAt, subject, folder 가 나온다 | 개발자 PC 의 웹 방식 설정 | worker | 없음(빌드 뒤 실행) | PR 전 |
| REQ2 | 19자리 숫자 ID 가 든 웹 응답 | `pnpm vitest run src/api/stream/web.test.ts` | ID 가 모든 자리 같은 문자열이다 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ3 | `Z`, `+0900`, 소수 초가 든 도착 시각 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | `+00:00`, `+09:00` 오프셋의 초 단위 문자열이다 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ4 | 페이지 상한, 같은 커서, 커서 없음, 인증 실패, 통신 오류, 호출 한도 초과를 내는 가짜 클라이언트 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | 종료 코드가 각각 1, 1, 1, 2, 1, 6 이고 stdout 이 비어 있다 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ5 | 기존 테스트 | `git diff origin/main -- src/commands/stream/list.test.ts` 와 `pnpm test` | 차이가 없고 통과한다 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ6 | 15일 전 시각 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | API 호출 없이 종료 코드 3 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ7 | API 키 방식 가짜 설정 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | API 호출 없이 안내와 종료 코드 3 | 로컬 vitest | worker | 없음 | PR 전 |
| REQ8 | 도착 시각이 없거나 오프셋이 없는 메일 | `pnpm vitest run src/commands/stream/mail-index.test.ts` | 종료 코드 1, stdout 비어 있음 | 로컬 vitest | worker | 없음 | PR 전 |
