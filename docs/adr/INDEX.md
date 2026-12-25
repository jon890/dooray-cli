# Architecture Decision Records

각 ADR 은 결정의 무엇·왜·대안 기각만 담는다.
구현 세부는 코드에 있다.
자명한 사항은 기록하지 않는다.

ADR-NNN 내용은 `docs/adr/NNN-*.md` (번호 glob) 또는 아래 목록 링크로 찾는다. 다른 ADR 이 대체한 것은 `docs/adr/superseded/` 에 있고 맨 아래 「대체됨」 에 적는다.

아래 목록이 영역별 라우터다.

---

- [ADR-001](001-typescript-node.md) — TypeScript (Node.js) 선택
- [ADR-002](002-ky-http-client.md) — ky (HTTP 클라이언트)
- [ADR-004](004-disk-cache.md) — 디스크 캐시 (project·member·workflow)
- [ADR-005](005-postnumber-identifier.md) — postNumber 를 Post 식별자로 사용
- [ADR-006](006-editor-edit-flow.md) — $EDITOR 기반 수정 플로우
- [ADR-007](007-config-file-only.md) — config 파일 전용 (env var 폴백 없음)
- [ADR-008](008-member-ambiguity-error-candidates.md) — 멤버 모호성: 에러와 후보 출력
- [ADR-010](010-cache-file-split.md) — 캐시 파일 분리 (디렉토리 기반)
- [ADR-012](012-imap-mail.md) — IMAP 메일 연동
- [ADR-013](013-smtp-mail.md) — SMTP 메일 발송
- [ADR-015](015-file-attachment-307-redirect.md) — 파일 첨부 API 307 리다이렉트 수동 처리
- [ADR-016](016-setup-interactive-wizard.md) — `dooray setup` 대화형 초기 설정 마법사
- [ADR-019](019-post-create-metadata-options.md) — `post create` 메타데이터 옵션 (`--tag`/`--parent`/`--workflow`/`--milestone`)
- [ADR-020](020-post-input-unification-vitest.md) — post 명령 input 통합 (`--id`/URL/positional)과 첫 테스트 인프라 (vitest)
- [ADR-021](021-member-command-creator-enrich.md) — `member` 명령과 `comment list` Creator 이름 자동 채우기
- [ADR-022](022-feedback-gh-cli.md) — `dooray feedback` 명령과 GitHub 호출의 `gh` CLI 위임
- [ADR-023](023-feedback-last-run-tracking.md) — `dooray feedback --last` last-run 추적 (opt-in, 에러시만, 최소 세트, argv 패턴 마스킹)
- [ADR-024](024-comment-file-synthesis.md) — `dooray post comment file *` (post-level files API와 댓글 PUT 합성, 일반 파일 링크는 `dooray://<orgId>/files/<id>`, Issue #272)
- [ADR-025](025-post-cc-to-member-group.md) — `post edit/create` cc/to 에 member-group 추가 (full payload PUT과 `type: "group"`)
- [ADR-026](026-wiki-api-pitfalls.md) — Wiki API 호출 패턴 함정 (`parentPageId` 필수, `subject`/`title` 네이밍, 페이지 수정 3종 endpoint)
- [ADR-027](027-post-create-template.md) — `post create --template` 정책 (interpolation 기본 true, 사용자 옵션 우선 override, `--field` 사용자 변수 제외)
- [ADR-028](028-member-group-response-shape.md) — member-group 응답 shape — nested array unwrap과 id 직접 입력 fallback (Issue #65, #76)
- [ADR-029](029-wiki-page-file-multipart-order.md) — wiki page file multipart `type` 필드 순서 의존성 (Issue #70)
- [ADR-030](030-resolveproject-numeric-fallback.md) — `resolveProject` numeric 입력 cache 우회 fallback (Issue #78)
- [ADR-031](031-file-json-output-schema.md) — file 명령군 `--json` 출력 스키마 통일 (`post file`과 `wiki page file`, Issue #73)
- [ADR-032](032-wiki-page-delete.md) — wiki page delete 를 DELETE endpoint 로 구현 (Issue #87)
- [ADR-033](033-messenger-send.md) — messenger send / channel-send Dooray Messenger API 래핑 (Issue #88)
- [ADR-034](034-wiki-tree-drill-down.md) — wiki tree 레벨별 drill-down 재귀 조립 (flat list endpoint 부재, Issue #101)
- [ADR-035](035-managed-skill-lifecycle.md) — Claude Code·Codex 스킬 명시 갱신과 버전·해시별 관리형 저장소
- [ADR-036](036-delete-confirmation-policy.md) — 삭제 명령 공통 확인·비대화형 선차단 정책
- [ADR-037](037-bulk-post-collection-pitfalls.md) — 업무 대량 수집 시 Dooray API 함정 (그룹 담당·조용한 속도 제한·목록 응답 body 부재)
- [ADR-038](038-persona-skill-outside-managed-install.md) — `dooray-persona` 스킬을 관리형 설치 체계 밖에 둔다
- [ADR-039](039-rate-limit-token-bucket.md) — Dooray 요청 제한을 응답 헤더로 보정하는 클라이언트 토큰 풀
- [ADR-040](040-mail-url-to-uid-lookup.md) — 웹 메일 주소의 mail id 를 시각으로 풀어 IMAP UID 를 찾는다 (Issue #141)
- [ADR-041](041-project-tag-write-scope.md) — 프로젝트 태그 쓰기를 공식 문서 지원 범위(생성·그룹 속성)로 한정 (Issue #146)
- [ADR-042](042-cache-invalidation-on-mutation.md) — 캐시의 유효성을 깨는 변경은 services 계열이 맡고 그 안에서 캐시를 지운다 (엔티티 mutation, config 의 계정·환경 변경)
- [ADR-043](043-wiki-name-search-and-project-column.md) — 위키를 이름으로 찾는 `wiki list --search` 와 목록의 project 열, `dooray://` 앞 숫자가 orgId 임을 알리는 오류 안내 (Issue #154)
- [ADR-044](044-post-input-error-completed-command.md) — post 입력 오류가 실제 실행 인자를 고쳐 만든 완성 명령을 보여준다 (Issue #154)
- [ADR-045](045-wiki-page-standalone-fetch.md) — 위키 페이지를 페이지 ID 하나로 조회하고 wikiId 를 응답에서 얻는다 (공식 `GET /wiki/v1/pages/{page-id}`, Issue #154)
- [ADR-046](046-official-api-doc-precedence.md) — API 동작의 근거는 공식 문서이고 저장소 서술이 어긋나면 저장소를 고친다 (Issue #154)
- [ADR-047](047-wiki-page-move.md) — 위키 페이지 이동을 공식 move endpoint 로 감싸 `wiki page move` 로 둔다 (Issue #148)
- [ADR-048](048-checks-to-mjs.md) — 문서 검사 스크립트를 셸에서 `node:` 빌트인만 쓰는 `.mjs` 로 옮긴다
- [ADR-049](049-config-read-result-states.md) — `getConfig` 가 파일 부재와 손상과 읽기 실패를 구분해 돌려준다 (Issue #151)
- [ADR-050](050-agent-overlay-boundary.md) — 전용 agent 를 두지 않고 저장소 고유 지침은 오버레이가 문서 경로로 실어 코어 역할 계약에 얹는다
- [ADR-051](051-json-large-integer-precision.md) — 응답 JSON 의 큰 정수를 `ky` 의 `parseJson` 공통 파서로 문자열 보존 (`direct-send` 의 log-id 손실)
- [ADR-052](052-messenger-thread-send.md) — 메신저 스레드 생성을 `thread-send` 한 명령에 `--log` 분기로 둔다 (`threadChannelId` 필드 부재 실측)
- [ADR-053](053-body-mimetype-preservation.md) — 본문 수정 시 기존 mimeType 을 보존하고 `--mime-type` 으로 덮어쓴다 (신규 작성은 markdown 기본 유지)
- [ADR-054](054-private-project-resolution.md) — 개인 프로젝트 코드는 공용 목록에서 실패한 자리에서 private 목록을 받아 다시 찾는다 (Issue #173)
- [ADR-055](055-body-mimetype-aware-markup.md) — 본문에 마크업을 넣고 빼는 경로는 그 본문의 mimeType 에 맞는 문법을 쓴다 (Issue #173)
- [ADR-056](056-json-enrichment-behind-option.md) — `--json` 의 raw 유지는 그대로 두고 이름 보강은 `--with-tag-names` 로 연다 (Issue #174)
- [ADR-057](057-download-all-includes-inline-files.md) — `download-all` 은 첨부 목록과 본문에 삽입된 파일을 함께 받는다 (Issue #171)
- [ADR-058](058-unknown-option-usage-hint.md) — 알 수 없는 옵션 오류에 그 이름의 실제 사용법을 붙인다 (Issue #170)
- [ADR-059](059-plan-check-owned-by-skill.md) — plan 검사는 `plan` 스킬의 `verify_task.ts` 가 소유하고 저장소 검사기와 CI 스텝을 없앤다
- [ADR-060](060-mail-reply-confirmation-policy.md) — 메일 답장은 입력 형식과 무관하게 확인을 거친다 (UID 직접 입력 포함, Issue #179)
- [ADR-061](061-messenger-logs-read.md) — 메신저 대화방 읽기를 `messenger logs` 로 두고 이전 메시지는 `--before` 로 이어 받는다 (한 번 상한 1000, `logId` 커서·없는 ID 에 빈 목록·날짜 필터 부재 실측)
- [ADR-062](062-undocumented-endpoint-policy.md) — 공식 문서에 없는 endpoint 는 조건 넷을 채운 읽기 전용에만 쓴다
- [ADR-063](063-calendar-read-commands.md) — 캘린더는 읽기 세 명령만 두고 기간은 항상 양끝을 보낸다 (기간 상한 50일·종일 `endedAt` exclusive·목록 `me` 로 참여 판정 실측)
- [ADR-064](064-post-list-filters.md) — `post list` 에 사람·상위 업무·기간·정렬 필터를 열고 기간과 정렬은 CLI 가 검증한다 (날짜만 준 범위·`~B`·같은 시각 400, 모르는 `order` 무시, 끝 `9999-12-31` 500 실측. 멤버 옵션은 한 명)
- [ADR-065](065-body-partial-replace.md) — 본문 부분 치환을 `post replace` 와 `wiki page replace` 로 둔다 (정확 일치·유일성 규칙, 업무 `version` 조건부 갱신은 현재 값을 얻을 수 없어 미사용 실측)
- [ADR-066](066-messenger-channels.md) — 대화방 목록을 `messenger channels` 로 두고 필터·정렬은 클라이언트에서 한다 (`size` 무시·제목 빈 방 154/230 실측, 제목 없는 방은 참여자 이름으로 표시, 숨긴 방 기본 제외와 제외 알림, 숨김 방향 실측)
- [ADR-067](067-attachment-file-name-decoding.md) — 첨부 다운로드 파일명을 `Content-Disposition` 에서 풀어 NFC 로 저장하고 실패하면 목록 이름, `<fileId>.<ext>` 순으로 대체한다 (fetch 의 Latin-1 헤더 mojibake·RFC 2047 확인). 단일 다운로드에 `--output-file` 을 둔다
- [ADR-068](068-comment-add-rejects-empty-body.md) — `post comment add` 는 어느 입력 경로든 빈 본문·공백뿐인 본문을 API 호출 전에 거부한다 (`--allow-empty` 없음, `$EDITOR` 경로 종료 코드 0 → 3)
- [ADR-069](069-macos-keychain-secret-store.md) — macOS 에서는 `apiKey`·`imapPassword` 를 로그인 키체인에 두고 저장 시점에 옮긴다. 읽기는 필드마다 파일 값이 앞서고, 저장은 바뀐 필드만 쓰며 실패하면 키체인을 되돌린다. 기본 경로가 아닌 config 는 account 에 경로 해시를 붙인다 (`security -i` stdin 채택: `-w` 단독 tty 멈춤·argv 노출 실측, 비ASCII hex 출력으로 새 값은 출력 가능 ASCII 만 허용, 종료 코드 44·1, `HOME` 은 계정 홈으로, `apiKey` 누락은 OS 무관 미완료, 키체인 실패는 `unreadable`)
- [ADR-070](070-calendar-event-write.md) — 캘린더 일정 생성·수정·삭제를 `event create`·`edit`·`delete` 로 둔다 (생성은 `users`·`body` 키가 없으면 500, 수정의 `users` 는 통째 교체라 한쪽만 주면 기존 값으로 채움, 회차 id 수정은 반복 전체가 바뀌어 거부, `bymonthday` 쉼표 목록 전개, 이름 검색 부분일치라 정확일치만 인정 실측. 종일 여부는 `--start` 형식, 종일 `--end` 는 마지막 날 포함)
- [ADR-071](071-mail-attachment-download.md) — 메일 첨부는 `mail get` 이 보여 주는 순번으로 골라 `mail attachment` 로 저장하고, 기존 파일은 `--force` 없이 덮어쓰지 않으며, 대상 메일은 확인 없이 stderr 로 알린다 (Issue #222)
- [ADR-072](072-messenger-file-download.md) — 메신저 첨부 파일을 `messenger file download` 로 받고 `logs` 표 `참조` 칸에 파일 id 와 스레드 channelId 를 자르지 않고 보여준다 (공식 문서에 없는 경로, api 서버는 조합 검증 없이 항상 307·틀린 조합은 file-api 본문 없는 404 실측, 로그의 `file`·`thread` 필드와 `totalCount` 문자열 실측)
- [ADR-074](074-file-redirect-hardening.md) — 첨부 다운로드·업로드의 307 은 API 주소와 같은 도메인의 https 주소에만 인증 헤더를 싣고 파일 서버의 연쇄 redirect 는 막으며, 다운로드는 첫 응답까지 30초로 끊고 307 이 아니면 따라가지 않으며, 첨부 경로의 id 를 인코딩한다 (Issue #232, `file-api.dooray.com` 실측)
- [ADR-075](075-api-path-encoding.md) — 공개 구현의 API 경로는 `apiPath` tagged template 으로 만들어 끼운 값을 모두 `encodeURIComponent` 로 인코딩한다. `baseUrl`·쿼리·리터럴은 helper 밖에 두고, 인벤토리 스크립트가 `apiPath` 태그를 읽는다 (Issue #240)
- [ADR-076](076-mail-send-attach.md) — `mail send`·`mail reply` 의 `--attach` 는 발송 전에 모든 경로를 확인해 하나라도 일반 파일이 아니면 아무것도 보내지 않고, 크기 상한은 CLI 가 두지 않는다
- [ADR-077](077-mail-save-sent.md) — `mail send`·`mail reply` 는 한 번 만든 원문을 SMTP 로 보내고 IMAP `\Sent` 메일함에 같은 바이트로 `APPEND` 하며, 발송 뒤 저장이 실패해도 재발송하지 않고 경고와 종료 코드 0 으로 끝낸다
- [ADR-078](078-stream-list.md) — 활동 피드를 `stream list` 로 두고 `--all` 은 빈 배열까지, `--since` 는 응답 커서로 멈추며, 429 는 모든 명령에서 종료 코드 6 으로 끝낸다 (2주 5113건·한 페이지 189/200·나노초 커서·원소 시각 최대 29초 어긋남·`event.createdAt` 실측)
- [ADR-079](079-member-get-with-org.md) — `member get --with-org` 으로 소속 회사·부서·직책을 바쁨 시간 조회 응답에서 채운다 (부서 이름이 있어도 `id` 가 null 실측)
- [ADR-080](080-secret-file-exposure-warning.md) — `config.json` 의 평문 비밀값(macOS)과 비밀값을 담은 파일의 넓은 권한(macOS·Linux)은 고치지 않고 설정을 읽는 명령마다 경고하고, `doctor` 는 실패가 있으면 종료 코드 1 로 끝내며, 캐시는 폴더 0700·파일 0600 으로 쓴다 (2026-11-13 0644 평문 실측)
- [ADR-081](081-web-session-auth.md) — `auth-mode` 로 기본 인증을 고르고 웹 전용 명령은 저장된 SESSION 을 쓴다. 웹 세션 요청은 웹 응답을 공개 API 모양으로 바꾸고 [ADR-062](062-undocumented-endpoint-policy.md) 의 읽기 전용·조건 1~4 를 대체한다
- [ADR-082](082-code-structure.md) — 계층 폴더는 두고 api 안만 영역별(`types.ts`·`public.ts`·`web.ts`)로 나누며, 계층·영역 의존 규칙을 테스트로 막고(지금 위반은 허용 목록), 경로 별칭 `@/…` 을 쓴다. [ADR-014](superseded/014-ts-path-alias-deferred.md)·[ADR-017](superseded/017-api-types-single-file.md) 을 대체한다
- [ADR-083](083-web-only-stream-elements.md) — 웹 방식 `stream list` 는 공개 API 원소에 칸이 없는 웹 응답 항목(업무·일정 시스템 기록, 위키 활동, 일정 삭제 알림, 프로젝트 카드)을 `--with-changes` 를 줄 때만 웹 모양으로 내고, 옵션이 없으면 뺀 건수를 알린다 (2026-11-16 2주 응답에서 232건 제외 실측)
- [ADR-084](084-cc-group-cross-project-id.md) — `--cc-group`·`--to-group` 의 15자리 이상 숫자 ID 는 프로젝트 그룹 목록에 없어도 그대로 서버로 넘기고, 본문 멘션은 코드가 필요해 계속 거절한다
- [ADR-085](085-body-task-link-check.md) — `post create`·`edit` 와 `post comment add`·`edit` 는 사용자가 쓴 본문의 업무 링크(표시 글 대괄호, 같은 테넌트 웹 주소, 표시 번호와 postId 불일치)를 보내기 전에 검사해 종료 코드 7 로 멈추고, `--fix-links` 는 대괄호와 웹 주소만 고치며, 조회 실패는 경고만 한다. `--no-link-check` 로 끈다
- [ADR-086](086-drive-files.md) — `dooray drive` 의 업로드·폴더 만들기·이동은 같은 이름(NFC, 대소문자 무시, 파일과 폴더)을 CLI 가 미리 판정해 기본은 멈추고, `--new-version` 일 때만 기존 파일의 새 버전으로 바꾸며, 삭제는 휴지통이 기본이고 `--permanent` 로 영구 삭제한다 (2026-12-01 서버가 같은 이름 이동을 새 버전으로 합친 실측)
- [ADR-087](087-bulk-read-commands.md) — 내가 보낸 메시지와 프로젝트 횡단 업무 목록은 읽기만 하고, 호출 간격·동시 개수·상한으로 토큰 버킷을 넘지 않게 한다 (횡단 업무 목록 API 없음)

## 대체됨

- [ADR-014](superseded/014-ts-path-alias-deferred.md) — TypeScript Path Alias 보류. [ADR-082](082-code-structure.md) 가 대체
- [ADR-017](superseded/017-api-types-single-file.md) — `api/types.ts` 단일 파일 유지. [ADR-082](082-code-structure.md) 가 대체
- [ADR-018](superseded/018-setup-skill-install.md) — `dooray setup` 에서 Claude Code 스킬 설치. [ADR-035](035-managed-skill-lifecycle.md) 가 대체
