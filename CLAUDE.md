# dooray-cli 프로젝트 지침

## API 스펙 확인 절차

신규 endpoint 를 사용하거나 API 동작을 검증할 때는 아래 절차를 반드시 따른다.

Dooray 공식 API 문서: [https://helpdesk.dooray.com/share/pages/9wWo-xwiR66BO5LGshgVTg/2939987647631384419](https://helpdesk.dooray.com/share/pages/9wWo-xwiR66BO5LGshgVTg/2939987647631384419)

공개 페이지지만 React 앱이라 `WebFetch` 로는 본문을 못 읽는다.
`browser` 스킬로 열어 endpoint 와 request·response 스키마, 동작 특이점을 확인한 뒤 코드를 작성한다.
명령 목록과 유의할 점은 그 스킬이 소유한다.

문서에 없거나 직관에 반하는 동작은 그 코드의 머리 주석이나 `docs/api/` 에 확인한 날짜, 값과 함께 남긴다.
`docs/adr/` 에는 기술이나 구조를 고른 기록만 남긴다. 동작 규칙과 API 함정은 ADR 로 쓰지 않는다.

endpoint 가 있는지, 요청·응답 스키마와 동작 특이점은 공식 문서만을 근거로 삼는다.
저장소의 `docs/` 와 이 파일과 스킬 문서와 코드 주석에 적힌 API 서술은 근거가 아니라 그때의 확인 결과다.
그 서술과 공식 문서가 어긋나면 공식 문서를 따르고 저장소 서술을 고친다.
저장소 서술만 믿고 「page ID 만으로는 조회할 수 없다」 는 전제의 계획을 세웠다가 다시 쓴 적이 있다(Issue #154).

구현된 endpoint 와 공식 목록을 대조하려면 `pnpm api:inventory` 를 돌린다.

「구현에 있고 공식에 없는 것」 이 0건이 아니면 공식 문서를 열어 비공식 경로인지 스냅샷이 낡은 것인지 확인한다.
스냅샷이 낡았으면 `docs/api/official-endpoints.txt` 를 갱신하고, 비공식 경로인데 쓰기로 정했으면
그 스크립트의 `KNOWN_UNDOCUMENTED` 로 옮긴다.

### 공식 문서에 없는 endpoint

**공식 문서에 없는 endpoint 는 기본으로 쓰지 않는다.** API 키로 부르는 비공식 경로를 쓰려면
**읽기 전용**이어야 하고 아래 네 가지를 모두 채운다.

1. 공식 문서를 화면으로 열어 없다는 것을 확인하고, 확인한 날짜와 본 절의 이름을 `docs/api/` 에 적는다.
   `docs/api/official-endpoints.txt` 는 특정 시점의 스냅샷이라 대조만으로는 모자라다.
2. 응답 형태, 파라미터가 먹는지, 상한, 정렬을 실측해 `docs/api/` 에 적는다. 문서가 없으므로 그것이 유일한 명세다.
3. `scripts/api-endpoint-inventory.mjs` 의 `KNOWN_UNDOCUMENTED` 에 경로와 사유를 등록한다.
4. `README.md`, `skills/dooray-cli/SKILL.md`, 그 명령의 `--help` 셋에 예고 없이 막히거나 응답이 바뀔 수 있다고 적는다.

읽기 전용으로 제한하는 이유는 되돌리는 비용이다. 문서에 없는 경로는 호환을 약속받지 못한다.
조회가 막히면 명령이 실패할 뿐이지만, 생성·수정·삭제가 예고 없이 바뀌면 데이터가 의도와 다르게 남는다.
읽기 전용이 아닌 비공식 경로가 꼭 필요하면 이 절을 먼저 고치고 근거를 남긴다.
스냅샷을 갱신할 때 `KNOWN_UNDOCUMENTED` 도 다시 보고, 공식 문서에 실린 항목은 목록과 경고 문구를 함께 지운다.
스냅샷에 비공식 경로를 끼워 넣지 않는다.

**웹 세션으로 부르는 웹 경로(`/wapi`·`/v2/wapi`)는 예외다**([ADR-081](docs/adr/081-web-session-auth.md)).
API 키 방식에서 웹 전용 명령이 웹 세션으로 실행하는 경우도 같다.

- 쓰기도 허용한다.
- 조건 1 은 endpoint 마다 하지 않는다. 웹 경로 전체가 공식 문서에 없다.
- 실측은 `docs/api/web-endpoints.md` 색인과 영역별 `docs/api/web-endpoints/*.md` 에 메서드마다 남긴다.
- `KNOWN_UNDOCUMENTED` 에는 등록하지 않는다. `api:inventory` 는 공개 API 클라이언트만 읽는다.
- 사용자 경고는 명령마다 두지 않고, 웹 방식을 켜는 순간과 `doctor`, `README.md`, `skills/dooray-cli/SKILL.md` 에 둔다.

## 빌드 & 실행

```bash
pnpm install          # 의존성 설치
pnpm run build        # tsup 빌드 (dist/index.js 단일 번들)
pnpm tsc --noEmit     # 타입 체크 전용 (런타임 번들에는 미사용)
pnpm test             # vitest 단위 테스트
node dist/index.js    # 직접 실행
dooray                # 글로벌 링크 시
```

새 의존성을 추가하면 `package.json` 의 `exports` 맵 진입점이 의도와 맞는지 확인한다.
`moduleResolution: "Bundler"` 는 Node16 보다 exports 검증이 느슨해 잘못된 진입점이 조용히 통과한다.

## 디렉토리 구조

`docs/code-architecture.md` 가 폴더 배치, 새 파일의 자리, 의존 방향, 이름 규칙을 담는 단일 소스다.
파일 하나하나가 무엇을 하는지와 왜 그런지는 그 파일의 머리말 주석이 소유한다.
기술이나 구조를 고른 이유만 `docs/adr/` 가 갖는다.
새 파일을 더할 때 그 문서에 줄을 더하지 않는다.

## 코드 컨벤션

- HTTP 클라이언트: `ky` 
- 빌드: `tsup` (CJS 단일 번들, shebang 포함)
- 패키지 매니저: `pnpm`
- 캐시: `~/.dooray/cache/` 에 파일별 분리 — 담는 값과 TTL 은 `src/cache/types.ts`, 경로는 `src/cache/store.ts`. 저장 형식의 정의 위치는 `docs/data-schema.md` 가 모은다
- config: `~/.dooray/config.json` (env var 폴백 없음)
- 에러: `DoorayCliError(message, exitCode)` 로 통일. 종료 코드의 값과 뜻은 `src/utils/exit-codes.ts` 가 갖는다
  - 명령은 던지기만 하고 `process.exit` 를 부르지 않는다. 부르면 `src/index.ts` 의 전역 catch 가 맡는 `오류: ` 접두사, 종료 코드, `trackLastRun` 기록을 건너뛴다
- 테스트: 새 도메인 헬퍼와 복잡한 분기에는 vitest 단위 테스트를 함께 두기를 권한다
- 출력: 데이터는 stdout, 스피너/에러는 stderr
- import: 새 파일과 옮긴 파일은 경로 별칭 `@/…` 을 쓴다. 계층 사이 의존 방향은 `docs/code-architecture.md` 「의존 방향」 이 정하고, 어기면 `src/architecture.test.ts` 가 실패한다

## 명령 공통 규약

명령별 옵션과 동작은 `--help` 와 `skills/dooray-cli/references/` 에서, 결정 배경은 그 코드의 머리 주석, `docs/guide/`, `docs/adr/INDEX.md` 에서 찾는다. `README.md` 는 처음 온 사람을 위한 소개와 빠른 시작만 담는다. 여기에는 전 명령 공통 규약만 둔다.

- **입력 형식** — post get/edit/replace/done/workflow 와 post comment·post file 계열, wiki page get/edit/replace/delete/move 와 wiki page file·comment 계열이 공통으로 받는다. `post list`·`post search`·`post create` 는 받지 않는다
  - `<project> <number>` / `--id <id>` / `--url <url>` / 첫 positional 에 Dooray URL 직접 입력
  - wiki 의 `--id` 모드는 project 없이 단독으로 동작한다. `--project` 는 선택이며 주면 wikiId 해석 호출을 아낀다
- **옵션 이름**
  - 제목은 post·wiki 모두 `--title` 이다. `post list` 의 `--subject` 는 제목 키워드 필터다. `post create`·`post edit` 는 `--subject` alias 를 받지 않는다
  - 본문은 `--body` / `--body-file` (둘 다 `-` 로 stdin 을 받는다)
  - `config set <key> <value>` 의 값도 `-` 로 stdin 을 받는다 — 토큰이 셸 기록과 프로세스 목록에 남지 않게 하는 경로다
  - `post edit`, `wiki page edit`, `comment add`/`edit`, `messenger send` 계열은 제목·본문 옵션이 둘 다 없으면 `$EDITOR` 가 열린다. 비대화형으로 실행하는 예외(태그·참조자·담당자·`--mime-type`·`--dry-run` 등)는 `skills/dooray-cli/SKILL.md` 「본문 형식」 과 `skills/dooray-cli/references/post.md`, `skills/dooray-cli/references/mention-link.md` 가 소유한다. `create` 계열은 `$EDITOR` 폴백이 없고, 둘 다 없으면 에러 대신 빈 본문으로 생성한다
- **mail 계열 입력**: `mail get`·`mail reply` 는 IMAP UID 외에 메일 웹 주소와 그 주소의 mail id 도 받는다. mail id 는 도착 시각으로 풀어 UID 를 찾는다 (방법과 실측은 `src/api/mail/uid-lookup.ts` 머리 주석)
  - 세 입력 형식 모두 답장 발송 전에 원본을 보여주고 확인을 거친다. 확인 절차와 종료 코드 규약은 `src/commands/mail/reply.ts` 머리 주석이 소유한다
- **resolver 매칭**: 정확일치 → 이름 부분일치 → 모호하면 에러와 후보 목록 출력
- **출력**: `--json` 은 공개 API 응답 모양 유지(웹 방식은 공식 필드로 변환), `--quiet` 은 식별자만
  - 보강한 값이 필요하면 그것을 명시하는 옵션을 둔다. `post get --with-tag-names` 가 그 형태다.
    옵션을 주지 않은 호출의 출력은 달라지지 않는다. 보강 실패 처리는 `src/commands/post/get.ts` 주석이 갖는다
  - 예외: `stream list --with-changes` 는 공개 API 에 없는 웹 변경 기록을 웹 응답 모양 그대로 낸다. 옵션이 없으면 공개 API 모양만 낸다 ([stream 웹 경로 실측](docs/api/web-endpoints/stream.md))
  - 예외: `drive share` 는 공개 API 에 모양이 없어 웹 응답의 `{to, cc}` 를 그대로 낸다([드라이브 공유 스펙](docs/features/drive-share/spec.md))
- **파괴적 삭제 명령**: 확인을 기본으로 하고 `-y`/`--yes` 로 생략한다
  - TTY 확인의 기본값은 아니오다. 사용자가 거절하면 API를 호출하지 않고 정상 취소한다
  - non-TTY에서 `-y`/`--yes`가 없으면 설정 조회·resolver·API 호출 전에 `EXIT_PARAM_ERROR`(3)로 중단한다
  - 적용 범위와 이유는 `src/utils/delete-confirmation.ts` 머리 주석이 소유한다
- **post 목록 정렬**: 기본은 최신순 (`-createdAt`). `post list` 만 `--order` 로 바꿀 수 있다
- **무시되는 옵션**: 다른 옵션 때문에 효력이 없어진 옵션은 무시하고 stderr 로 경고한다

## 개인 식별 정보 / 사내 식별자 노출 금지 (public OSS)

아래 식별자는 git 추적 대상 어디에도 넣지 않는다. 테스트 fixture, 에러 메시지 예시, 이슈 본문도 포함한다.
구체적인 사내 식별자는 이 파일에도 적지 않는다. CLAUDE.md 자체가 public 이라 나열이 곧 노출이다.

| 노출 금지 | 대체 |
| --- | --- |
| 사내 Dooray 프로젝트 코드 | `<project>` |
| 사내 NHN 도메인 | `<tenant>` / `example.com` |
| 사내 이메일 | `user@example.com` |
| 실제 19자리 numeric ID (postId/pageId/memberId/projectId/groupId) | `<postId>` / `<pageId>` / `<memberId>` 등 |
| 실명 (사용자 본인, 동료 한국어 이름) | `<사용자A>` 또는 가상 이름(`홍길동`/`김철수`) |
| Dooray orgId (실제 19자리) | `<orgId>` |

커밋, 이슈 작성, 릴리스 전에 `node scripts/check-pii.mjs` 를 돌린다. CI 가 같은 스크립트로 PR 을 막는다.
검사 범위와 화이트리스트, 종료 코드는 그 스크립트가 소유한다.
가상 예시를 새로 쓰려면 스크립트의 `OK_PROJECTS` 나 `OK_DOMAINS` 에 먼저 추가한다.

PR 의 커밋 작성자, 커미터, `Co-Authored-By` 줄도 CI 가 `scripts/check-commit-authors.mjs` 로 검사한다.

## 에이전트 지침

전용 agent(`.claude/agents/`)를 만들지 않는다. 공용 스킬의 역할 계약을 그대로 쓰고, 저장소 고유 지침은 `.claude/*-overlay.md` 가 문서 경로로 실어 그 계약에 얹는다.
전용 agent 가 계약을 덮었을 때 테스트 작성과 중단 조건 같은 항목이 빠졌고, 두 곳에 베껴 두면 다시 갈라진다.
검토 역할도 편집 도구를 가지므로, 검토가 파일을 고쳤는지는 `git status` 로 확인한다.

## Git

커밋 메시지와 PR 제목·본문은 한국어로 작성한다.

이 저장소의 PR 본문, 이슈, 리뷰 회신과 PR 댓글은 미리보기 승인을 받지 않고 등록한다. 등록 전 `korean-check` 스킬은 그대로 거친다(사용자 결정 2026-10-23).
