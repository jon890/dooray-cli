# common

## 초기 설정

대화형 마법사로 한 번에 설정:

```bash
dooray setup   # 인증 방식, 클라우드·테넌트, 인증 값, 메일 설정을 대화형으로 진행
```

또는 개별 수동 설정:

```bash
dooray config set base-url https://api.dooray.com
dooray config set api-key <YOUR_API_TOKEN>   # https://{org}.dooray.com/setting/api/token
dooray doctor                                 # 설정 검증
```

`doctor` 는 설정 손상, 읽기 실패, 미설정, API 연결 실패, 메일 인증 실패, 설정 파일 보안 실패가 있으면 종료 코드 1 로 끝난다.
경고만 있거나 스킬 미설치만 있으면 0 이다.
`doctor --json` 은 기존 평면 키를 유지하고 `checks` 배열에 `{ id, status, message, fix? }` 를 추가한다.
`status` 는 `pass`, `warn`, `fail` 이고 스킬 상태는 `checks` 에 포함하지 않는다.
메일은 저장된 인증 정보로 IMAP 로그인만 확인하고 메일은 읽지 않는다. 메일 서버 연결 실패와 응답 없음(10초), 메일 주소나 앱 비밀번호 중 하나만 있는 설정은 경고이고, 둘 다 없으면 통과다.
`doctor --json` 의 `mailLogin` 값은 `ok`, `auth-failed`, `failed`(연결 실패 등), `timeout`, `incomplete`, `not-configured`, `skipped`(설정 파일을 쓸 수 없어 확인하지 않음)다.
보안 실패 시 `fix` 에 나온 `config set track-last-run` 명령은 현재 실행 기록 값을 유지하며 파일을 다시 저장한다.
읽기 명령은 파일이나 키체인을 자동으로 고치지 않는다.

값 자리에 `-` 를 주면 stdin 에서 읽는다. 토큰을 명령 인자로 넘기지 않을 때 쓴다.

저장된 값은 `dooray config get <key>` 로 확인한다. 키를 생략하면 전체를 낸다.

```bash
printf '%s' "$TOKEN" | dooray config set api-key -
```

인자로 넘긴 값은 셸 기록과 프로세스 목록에 남는다.
stdin 값은 양끝 공백을 지운 뒤 저장하고, 비어 있으면 저장하지 않고 종료 코드 3 으로 끝낸다.

## 웹 인증

API 키를 쓸 수 없으면 setup 의 첫 질문에서 web 을 선택한다. 클라우드·테넌트를 확인한 뒤 브라우저 개발자 도구의 Application → Cookies 에서 SESSION 값을 복사해 가려진 입력에 넣는다.
쿠키는 비밀값이며 macOS 로그인 키체인, 다른 OS 는 0600 설정 파일에 저장한다. 값·SESSION=값·Cookie: 헤더 전체에서 SESSION 하나만 저장한다.
수동 설정은 다음 순서다. 쿠키를 인자로 넣거나 출력하지 않는다.

```bash
dooray config set base-url https://api.dooray.com
dooray config set tenant-name <tenant>
dooray config set auth-mode web
dooray config set session-cookie -
dooray doctor
```

web 은 비공식 웹 API 로 경로가 예고 없이 바뀔 수 있다. SESSION 은 계정의 모든 권한을 가진다.
쿠키 만료·브라우저 로그아웃 뒤에는 SESSION 을 다시 넣는다. 401·로그인 리다이렉트는 종료 코드 2 로 끝나며 쿠키 재입력, 403 은 권한 확인 안내다.
doctor 는 API 키가 없어도 웹 설정을 검사하며 캐시 없이 getMe 로 쿠키 유효성을 확인한다. authMode 키가 현재 방식을 나타내고 auth-mode 항목의 warn 은 종료 코드를 실패로 만들지 않는다.
`config get session-cookie` 는 유무만 보여 준다. auth-mode 를 api-key 로 바꿔도 저장한 쿠키는 지우지 않는다.
API 키 방식에서 `post comment react` 를 쓸 때는 `tenant-name` 을 설정하고 `dooray config set session-cookie -` 로 쿠키를 저장한다. 쿠키가 없거나 만료되면 리액션 명령이 종료 코드 3 으로 같은 입력 방법을 안내한다. `doctor` 는 쿠키가 저장됐는지 보여 준다.
인증 방식·쿠키를 바꾸면 캐시를 비우고, 웹 방식은 테넌트 이름 변경도 같다.

지원 명령·옵션과 빠질 수 있는 필드는 [설정 가이드의 웹 방식 지원 범위](https://github.com/jon890/dooray-cli/blob/main/docs/guide/setup.md#웹-방식의-지원-범위)를 따른다.
API 방식의 사용법과 출력은 유지한다.

## Claude Code·Codex 스킬 관리

```bash
dooray skill status          # 설치 상태 확인
dooray skill install         # Claude Code와 Codex에 함께 설치
dooray skill update          # 양쪽을 현재 CLI 버전의 스킬로 갱신
dooray skill status --json   # 전체 상태와 agents.claude / agents.codex 상세 출력
dooray skill status --quiet  # 양쪽 상태를 합친 토큰 하나만 출력
```

Claude Code 와 Codex 양쪽에 같은 스킬을 설치하며, Codex 가 없어도 양쪽을 함께 관리한다.
Codex 에서는 `$dooray-cli` 로 호출한다. 새 스킬이 보이지 않으면 Codex 를 다시 시작한다.
JSON 의 `agents` 에 에이전트별 상세 정보가 있고, `status` 는 전체 상태다.

상태 토큰:

| 상태 | 의미 | 복구 |
|---|---|---|
| `missing` | 설치 경로가 없음 | `dooray skill install` |
| `current` | 양쪽 모두 현재 CLI 버전의 스킬 링크 | 조치 없음 |
| `outdated` | 다른 버전의 dooray-cli 스킬 링크 | `dooray skill update` |
| `broken` | 링크 대상이 사라짐 | `dooray skill update` |
| `corrupt` | 관리 저장소 manifest가 없거나 형식·경로·해시가 맞지 않음 | 내용 확인 후 `dooray skill update --force` |
| `unmanaged` | 직접 만든 파일·디렉터리 또는 알 수 없는 링크 | 내용 확인 후 `dooray skill update --force` |
| `modified` | 관리형 저장소 전환 뒤 사용자 수정이 감지된 상태 | 내용 확인 후 `dooray skill update --force` |

`--force` 는 기존 항목을 `.backup-<timestamp>` 로 옮긴 뒤 교체한다. 내용을 확인한 다음에만 쓴다.
양쪽 경로를 먼저 검사하므로 한쪽에 보호할 항목이 있으면 다른 쪽도 변경하지 않는다.
전체 상태는 `corrupt`, `modified`, `unmanaged`, `broken`, `outdated`, `missing`, `current` 순으로 먼저 해당하는 토큰이다.

CLI 를 새 버전으로 설치했으면 `dooray skill update` 를 직접 실행해야 양쪽 스킬 파일이 갱신된다.

## 출력 모드

기본은 사람이 읽는 표다. 파싱과 체이닝에는 `--json`, 식별자만 필요한 스크립트에는 `--quiet` 을 쓴다.

---

## 멤버 검색 (`member search`)

organization 전체를 검색한다. 프로젝트 멤버 목록(`project members`)과 달리 프로젝트 범위에 묶이지 않는다.

기본은 이름 검색이다. 이메일(`--email`, 콤마로 여러 개)과 사번(`--user-code`, `--user-code-exact`)으로도 찾는다. 나머지 옵션은 `dooray member search --help` 를 본다.

`--to` 와 `--cc` 에 넣을 organizationMemberId 를 찾을 때 쓴다.

## 멤버 소속 (`member get --with-org`)

멤버 상세 응답에는 회사·부서·직책이 없다. `--with-org` 를 주면 셋을 함께 조회한다.

```bash
dooray member get <memberId> --with-org          # 회사:, 부서:, 직책: 줄이 더해진다
dooray member get <memberId> --json --with-org   # organization 키가 더해진다
```

`--json` 에 더해지는 형태는 아래와 같다. 값이 없는 항목은 `null` 이다.

```json
"organization": {
  "defaultOrganization": { "id": "<orgId>", "name": "예시회사" },
  "primaryDepartment": { "id": null, "name": "개발1팀" },
  "positionName": "매니저"
}
```

- 부서는 이름이 있어도 `id` 가 `null` 로 올 수 있다. 부서 유무는 `name` 으로 판단한다
- 조회가 실패하거나 응답에 그 멤버가 없으면 아무것도 출력하지 않고 멈춘다. 종료 코드는 응답에 그 멤버가 없거나 일반 API 오류면 1, 401·403 이면 2, 429 면 6 이다
- `--quiet` 과 함께 주면 효력이 없고 stderr 로 경고한다

---

## 제약사항 (Dooray API 한계)

CLI로 처리 **불가능한** 작업. 아래 항목을 요청받으면 웹 UI 사용을 안내할 것.

| 작업 | 대체 경로 | 근거 |
|---|---|---|
| 프로젝트 삭제 | 웹 UI (admin 페이지) | API 미지원 |


---

## 피드백 (GitHub Issue 등록)

`dooray feedback` 명령으로 dooray-cli GitHub issue를 직접 등록한다 (`gh` CLI 위임).

```bash
# 논인터랙티브 (non-interactive — 에이전트 자동화용)
dooray feedback --title "버그 제목" --body "재현 방법" --label "bug"

# --last 모드 (직전 에러 자동 첨부 — track-last-run 활성화 필요)
dooray config set track-last-run true
dooray feedback --last --title "에러 제목" --body "추가 설명" --dry-run  # 미리보기
dooray feedback --last --title "에러 제목" --body "추가 설명" --yes      # 실제 등록
```

`--last` 는 직전 실행 기록을 공개 GitHub 이슈에 싣는다.
그래서 `--title` 을 줘도 본문 미리보기를 stderr 로 내고 확인을 받는다.
터미널이 아닌 환경에서 `--yes` 가 없으면 등록하지 않고 종료 코드 3 으로 끝난다.
에이전트는 미리보기에 비밀값이 없는지 사용자에게 확인받은 뒤 `--yes` 로 다시 실행한다.



## 에러 핸들링

CLI 에러 발생 시 복구 방법:

| 에러 메시지 | 원인 | 복구 방법 |
|------------|------|-----------|
| `프로젝트를 찾을 수 없습니다: xxx` | 프로젝트 코드/ID 오류 | `dooray project list --search "xxx"` 로 정확한 코드 확인 |
| `복수의 멤버가 매칭됩니다: "김"` | 이름이 모호함 | 에러 메시지의 후보 목록에서 정확한 이름으로 재시도 |
| `멤버를 찾을 수 없습니다: xxx` | 해당 프로젝트에 멤버 없음 | `dooray project members <project>` 로 멤버 목록 확인 |
| `워크플로우를 찾을 수 없습니다: xxx` | 워크플로우 이름 오류 | `dooray project workflows <project>` 로 확인 |
| `API 호출 실패 (401)` (종료 코드 2) | API 키 만료/오류 | `dooray doctor` 로 설정 검증 |
| 웹 방식에서 401 이나 로그인 화면으로 보내는 리다이렉트 (종료 코드 2) | SESSION 쿠키 만료·로그아웃 | 쿠키를 다시 넣는다 (`config set session-cookie -`). |
| `웹 방식에서는 지원하지 않습니다. auth-mode 를 api-key 로 바꾸세요.` (종료 코드 3) | 웹 방식이 지원하지 않는 명령이나 옵션 | 사용자에게 API 키 방식으로 바꿀지 묻는다. 묻지 않고 `auth-mode` 를 바꾸지 않는다 |
| `mise ERROR No version is set for shim: dooray` | 저장소가 mise 설정(`mise.toml`, `.tool-versions` 등)으로 Node.js 를 고정해, 전역 Node.js 에만 깔린 shim 이 CLI 가 뜨기 전에 실패함. `dooray doctor` 로도 잡을 수 없음 | `mise use -g npm:@bifos/dooray-cli` 로 mise 에 전역 등록 (버전을 생략하면 최신 버전으로 고정됨) |
| `API 호출 한도를 넘었습니다 (429)`, 종료 코드 6 | 재시도 3회 뒤에도 호출 한도 초과 | 잠시 기다렸다 다시 실행. 종료 코드 6 은 다른 API 오류(1)와 구분된다 |
| `본문의 업무 링크 N개가 형식에 맞지 않아 보내지 않았습니다` (종료 코드 7) | 직접 조립한 업무 링크의 대괄호·웹 주소·postId 문제 | `고친 꼴:` 줄대로 본문을 고치거나 `--fix-links` 로 다시 실행 ([mention-link.md](mention-link.md)) |
| non-TTY 삭제 실행이 종료 코드 3으로 중단됨 | 삭제 확인용 yes 플래그가 없음 | `-y` 또는 `--yes`를 붙여 다시 실행 |

## API 호출 제한

Dooray API 는 토큰 버킷 방식으로 호출 수를 제한하고, 현재 값을 응답 헤더로 알려 준다.

| 헤더 | 뜻 | 2026년 실측 |
| --- | --- | --- |
| `x-ratelimit-replenish-rate` | 초당 충전되는 횟수 | 5 |
| `x-ratelimit-burst-capacity` | 한 번에 몰아 쓸 수 있는 횟수 | 20 |
| `x-ratelimit-remaining` | 지금 남은 횟수 | 0 이상 |

공식 문서는 숫자가 예고 없이 바뀔 수 있으니 헤더 값을 기준으로 삼으라고 한다.
CLI 는 헤더 값에 맞춰 호출 간격을 조절하고, 429 를 받으면 재시도한 뒤 그래도 실패하면 종료 코드 6 으로 끝난다.

업무 하나를 본문, 댓글 목록, 첨부 목록, 첨부 내려받기까지 읽으면 평균 12.8회를 호출했다(2026년 한 서비스의 운영 로그 실측).
초당 5회 기준으로 업무 하나에 약 2.6초가 든다. 많은 업무를 읽는 자동화는 이 값으로 걸릴 시간을 어림한다.

설계 배경은 [호출 제한 대응 기록](https://github.com/jon890/dooray-cli/blob/main/docs/adr/039-rate-limit-token-bucket.md)과 [일괄 조회 명령 기록](https://github.com/jon890/dooray-cli/blob/main/docs/adr/087-bulk-read-commands.md)에 있다.

---

## projectId 직접 입력 시나리오

AI agent 가 `member=me` 응답에 없는 프로젝트의 업무를 다뤄야 할 때:

1. **사용자가 projectId (15+자리 numeric) 를 줬으면 그대로 명령에 사용**:
   ```bash
   dooray post search 1234567890123456789 "keyword"
   ```

2. **사용자가 코드만 줬고 cache 매칭 실패 (member 아닌 프로젝트)**:
   - 에러 메시지의 안내 확인
   - 사용자에게 "프로젝트 ID 가 필요합니다 — Dooray UI 의 프로젝트 URL 에서 확인 가능" 요청
   - 또는 `dooray project list --type private` 로 private 캐시 갱신 시도

3. **권한 없는 projectId**: 4xx 로 실패한다. 에러 메시지를 사용자에게 그대로 보고한다.


## 캐시

이름 기반 조회 대상(프로젝트·멤버·태그·템플릿 등)은 `~/.dooray/cache/` 에 캐시된다.
무엇이 캐시됐는지는 그 디렉터리를 열어 확인한다. npm 으로 설치한 환경에는 저장소 문서가 없다.

```bash
ls -R ~/.dooray/cache/
```

캐시가 오래된 것 같으면:

```bash
dooray cache clear     # 전체 캐시 삭제 (다음 실행 시 자동 갱신)
dooray cache refresh   # 같은 삭제를 하고 자동 갱신 예정임을 알린다
```

지울 캐시가 없어도 종료 코드 0 으로 끝난다. 삭제에 실패하면 종료 코드 5 로 끝나므로
성공 메시지를 확인하지 말고 종료 코드로 판단한다.

`api-key`, `base-url`, `auth-mode`, `session-cookie` 를 바꾸면 캐시가 함께 비워진다. 웹 방식은 `tenant-name` 을 바꿔도 같다.
캐시는 계정과 접속 환경별로 나뉘지 않아서, 비우지 않으면 이전 계정의 프로젝트와 멤버가 남아 잘못 매칭된다.
같은 값을 다시 설정하는 경우와 지울 캐시가 없는 경우에는 비우지 않고 안내도 나오지 않는다.
