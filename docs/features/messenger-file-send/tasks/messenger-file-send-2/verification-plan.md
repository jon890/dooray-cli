# 스레드 파일 전송과 대화방 웹 주소 인수 검증 계획

## 인수 검증 계획

| 요구사항 | 준비 조건 | 실행 절차 | 기대 결과 | 실행 환경 | 실행 담당 | 선행 조건 | 시점 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REQ2 | 목 HTTP 와 임시 파일 | `pnpm vitest run src/commands/messenger/send-files.test.ts src/api/messenger/web.test.ts` | 대화방 글, 스레드 첫 글, 스레드 파일 순서로 웹 요청이 나가고 `--log` 분기는 스레드 채널에만 파일을 보낸다. 종료 코드 0 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ2 | 사용자 계정의 나와의 대화방, 약 5MB 파일 하나 | 코디네이터가 `dooray messenger channels --type me --quiet` 로 방 id 를 정한 뒤 `thread-send --channel <그 id> --body "실측" --thread-body "첫 글" --file <파일>` 을 실행한다. 반환된 스레드 채널의 `logs` 에서 메시지 순서를 보고, 부모 방 `logs` 에 그 파일이 없는지 본다. `messenger file download` 로 받은 바이트를 원본과 비교한다. 확인 뒤 웹 화면에서 실측 메시지를 지운다 | 스레드 `logs` 는 첫 글 다음 파일 순서다. 부모 방 `logs` 에는 대화방 글만 있고 파일 메시지는 없다. 내려받은 바이트가 원본과 같다 | 사용자 계정, 나와의 대화방 | 코디네이터 | 없음 | PR 전 |
| REQ4 | 목 HTTP 와 임시 파일 | 같은 vitest 파일에서 `--file` 만 준 `thread-send`, `--body-file` 과 `--file`, `--log` 와 `--file` 을 실행한다 | `--file` 만 주면 종료 코드 3 이고 요청과 편집기가 없다. `--body-file` 은 대화방 글로 전송된다. `--log` 와 파일만 주면 스레드에는 파일만 있고 편집기가 열리지 않는다 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ6 | 목 HTTP. 파일 업로드 둘 중 둘째가 HTTP 413 또는 401 | 같은 vitest 가 `thread-send --body --thread-body --file` 세 개를 실행한다 | stdout 이 비고 셋째 파일 요청이 없다. 413 은 보낸 log-id, 못 보낸 파일 이름, 스레드 채널 id, `channel-send --channel` 예시가 있다. 401 은 그 내역 뒤에 세션 저장 안내와 종료 코드 3 이다. 스레드 생성 실패는 예시 없이 `스레드 채널 id: 없음` 이다 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ7 | 세션 쿠키가 없는 설정, 테넌트가 example 인 설정 | 같은 vitest 가 `--file` 있는 `thread-send` 를 두 설정으로 실행한다 | 세션 없음은 종료 코드 3 과 `dooray config set session-cookie -`, 요청 0건. 주소를 정할 수 없으면 종료 코드 4 와 `dooray setup`, 요청 0건. 세션이 있으면 `threads/create-and-send` 와 Authorization 헤더가 없다 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ9 | 목 HTTP | 같은 vitest 가 `--json` 과 `--quiet` 와 `--file` 없는 `thread-send` 를 실행한다 | `--json` 은 이 호출이 보낸 메시지의 배열이고 파일 원소만 `file.id`, `title`, `fileName`, `fileSize`, `mimeType` 을 가진다. `--quiet` 은 스레드 채널 id 한 줄이다. `--file` 이 없으면 `--json` 이 객체가 하나다 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ10 | 목 클라이언트. 테넌트 my-org 와 민간, 공공 클라우드 base URL. 주소를 정할 수 없는 기본 설정 | `pnpm vitest run src/commands/messenger/channels.test.ts` | 표에 `https://my-org.dooray.com/messenger/popup/<id>` 와 공공 호스트 `public-org.gov-dooray.com` 의 같은 경로가 말줄임 없이 있다. 주소를 정할 수 없으면 칸이 비고 stderr 에 `dooray setup` 이 한 번 있으며 명령은 성공한다 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ10 | 사용자 계정의 대화방 목록 | 코디네이터가 `dooray messenger channels` 표의 주소 하나를 새 브라우저 탭에서 연다 | 그 대화방이 단독 창으로 열린다. 호스트는 설정한 클라우드와 같다 | 사용자 계정, 브라우저 | 코디네이터 | 없음 | PR 전 |
| REQ11 | 목 클라이언트. 주소를 정할 수 있는 설정과 없는 설정 | 같은 channels vitest 가 `--json`, `--json --with-url`, `--quiet --with-url`, 주소 불가 `--with-url` 을 실행한다 | `--with-url` 이 없으면 `webUrl` 이 없다. 있으면 모든 원소의 `webUrl` 이 표 주소와 같다. `--quiet --with-url` 은 id 만 낸다. 주소를 정할 수 없는 `--with-url` 은 종료 코드 4, `dooray setup`, 목록 요청 0건, stdout 없음 | 워크트리의 vitest | worker | 없음 | PR 전 |
| REQ12 | 구현된 도움말과 참조 문서 | 위 두 vitest 와 `node scripts/check-doc-paths.mjs --strict`, `node scripts/check-public-refs.mjs` | `thread-send --help` 에 `--file`, 세션, 공식 API 문서에 없는 경로 안내가 있다. 참조 문서에 `thread-send` 파일 순서와 `messenger/popup`, 단독 창, 공식 주소가 아니며 바뀔 수 있다는 안내가 있다. 두 스크립트의 종료 코드가 0 이다 | 워크트리 | worker | 없음 | PR 전 |
