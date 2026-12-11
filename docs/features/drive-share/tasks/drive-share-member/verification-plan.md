# 드라이브 사람별 공유 인수 검증 계획

## 인수 검증 계획

사용자 결정(2026-12-11)으로 실제 계정의 쓰기(REQ1, REQ3, REQ4 의 실제 계정 행)는 실행하지 않는다. 그 행은 단위 테스트(`src/commands/drive/share.test.ts`)로 확인하고, 실제 계정은 읽기(`share list`)만 한다.

| 요구사항 | 준비 조건 | 실행 절차 | 기대 결과 | 실행 환경 | 실행 담당 | 선행 조건 | 시점 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REQ1 | 사용자가 정한 버릴 수 있는 확인용 파일과, 처음에 공유되지 않은 사람. 실행 전 `share list --json` 으로 원래 상태를 저장한다 | `drive share add <파일> <드라이브> --viewer <사람>` 뒤 `drive share list` | 보기 칸에 그 사람, stdout 에 바뀐 한 줄. 웹 공유 창의 보기만 가능 칸에도 보인다. 첫 PUT 뒤 파일 이름과 크기가 그대로다 | 실제 계정, API 키 방식 설정과 저장된 세션 | worker | 없음(쓰기 전에 사용자가 파일과 사람을 정하고 승인한다) | PR 전 |
| REQ2 | mock 응답 | `src/resolvers/member.test.ts`, `src/commands/drive/share.test.ts` 실행 | 모호함과 못 찾음은 종료 코드 3, PUT 없음 | 단위 테스트 | worker | 없음 | PR 전 |
| REQ3 | REQ1 뒤 상태 | 같은 add 를 다시 부르고, `--editor` 로 다시 부른다 | 처음은 "이미 공유됨" 과 종료 코드 0, 다음은 보기에서 편집으로 이동하고 웹 공유 창의 편집 가능 칸에 보인다 | 실제 계정과 단위 테스트 | worker | 없음(쓰기 전에 사용자가 파일과 사람을 정하고 승인한다) | PR 전 |
| REQ4 | REQ3 뒤 상태 | `drive share remove --member <사람>` 뒤 list | 그 사람이 없고 `share list --json` 이 실행 전 저장한 상태와 같다 | 실제 계정 | worker | 없음(쓰기 전에 사용자가 파일과 사람을 정하고 승인한다) | PR 전 |
| REQ5 | 공유된 파일 | `drive share list`, `--json`, `--quiet` | 머리 "전체 N명(편집 a, 보기 b)", `{to, cc}`, 멤버 id | 실제 계정 읽기와 단위 테스트 | worker | 없음 | PR 전 |
| REQ6 | mock 설정 | `src/commands/drive/share.test.ts` 의 세션 없음, 만료, 드라이브 지정 없음, `--help` 사례 | 종료 코드 3 과 `dooray config set session-cookie -` 안내, 도움말의 웹 경로 문구 | 단위 테스트 | worker | 없음 | PR 전 |
| REQ7 | mock 응답 | `share.test.ts` 의 `share` 권한 없음, 없는 파일 사례 | 종료 코드 2 와 PUT 없음, 종료 코드 1 | 단위 테스트 | worker | 없음 | PR 전 |
