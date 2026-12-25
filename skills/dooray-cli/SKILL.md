---
name: dooray-cli
description: Dooray 업무 관리 CLI. 프로젝트/업무/댓글/위키 조회·생성·수정. AI 에이전트가 두레이 업무를 자동화할 때 사용. 팀 양식에 맞춰 업무 문서를 쓰거나 진행 기록 댓글을 남기는 일은 그 일을 맡은 업무 작성 스킬이 설치돼 있으면 그 스킬이 맡고, 이 스킬은 명령 문법과 조회, 단순 생성과 수정을 맡는다.
---

# dooray-cli

NHN Dooray API 를 호출하는 CLI 다. 인증 방식은 api-key(기본) 또는 web 이다.
web 방식의 설정, 쿠키 다루기, 지원 범위는 [common.md](references/common.md) 의 「웹 인증」 이 소유한다.
이 파일은 라우터이므로, 작업 영역에 맞는 reference 를 먼저 읽는다.

## 어느 reference 를 읽을지

| 하려는 일 | reference |
| --- | --- |
| 설치와 초기 설정, 출력 모드, API 제약, 에러 처리, API 호출 제한, 캐시, 피드백 등록 | [common.md](references/common.md) |
| 업무 식별, 생성, 수정, 삭제, 목록 필터링, 본문 일부 치환, 표 칸 안의 체크박스, 참조자와 담당자 변경, 첨부 보호, 부모 지정, 태그 | [post.md](references/post.md) |
| 업무 댓글 추가, 필터, 조회, 공개 API 의 댓글 첨부 제약 | [comment.md](references/comment.md) |
| 위키 페이지 조회·트리·삭제, 본문 일부 치환, 첨부와 인라인 이미지, 위키 댓글 | [wiki.md](references/wiki.md) |
| 그룹 멘션·cc 판단, 멘션·링크 자동 삽입, Dooray 마크다운 링크 | [mention-link.md](references/mention-link.md) |
| 워크플로우 판단 기준, 정형 task 자동화, 명령 체이닝 | [workflow.md](references/workflow.md) |
| IMAP 접속 준비와 서버 특성, 메일 원본 선택, 답장 전 확인, 첨부 저장 | [mail.md](references/mail.md) |
| 메신저 대화방 찾기, 메시지·스레드 읽기, 파일 받기, 스레드 보고 | [messenger.md](references/messenger.md) |
| 캘린더 기간 조회, 일정 상세, 참석자, 일정 생성·수정·삭제 | [calendar.md](references/calendar.md) |
| 프로젝트·개인 드라이브 목록, 파일 전송, 폴더 만들기, 이동과 삭제, 사람별 공유, 공유 링크 | [drive.md](references/drive.md) |
| 최근 활동(알림) 피드 읽기 | 이 파일의 「활동 피드」 절 |

## 대상 지정 방법

`post` 와 `wiki page` 아래에서 대상 하나를 가리키는 명령(댓글·첨부 계열 포함)이 아래 형태를 모두 받는다.
목록·검색·생성(`post list`, `post search`, `post create`)은 받지 않는다.

- `<project> <number>` — 업무는 번호, 위키는 `<project> <page-id>`
- `--id <postId>` / `--id <pageId>` — 위키는 `--project` 없이도 조회된다. 함께 주면 wikiId 를 해석하는 호출을 한 번 아낀다
- `--url <url>`
- 첫 인자에 Dooray URL 을 직접

받아들이는 URL 형식은 다음과 같다.

- `https://*.dooray.com/task/to/<postId>`
- `https://*.dooray.com/task/<projectId>/<postId>` — 브라우저 주소창 복사본
- `https://*.dooray.com/project/tasks/<postId>` — 업무 목록에서 업무를 열었을 때

## 실행 규칙

- 사용자가 Dooray URL 을 줬으면 그대로 첫 인자로 넘긴다 — resolve 단계를 건너뛰어 가장 빠르다
- 구조화 결과가 필요하면 `--json`, 다음 명령에 ID 만 넘길 때는 `--quiet` 를 쓴다
- 조회는 `--json` 으로 먼저 실행해 응답 구조를 확인한 뒤 쓰기 명령으로 넘어간다
- 쓰기 명령은 대상 ID 를 명시하고, 지원하면 `--dry-run` 으로 먼저 확인한다
- 긴 본문의 일부만 고칠 때는 `edit --body` 로 전문을 다시 보내지 말고 `post replace`/`wiki page replace` 로 바꿀 구간만 보낸다
- 이름 기반 조회(멤버·그룹·워크플로우·태그)는 부분일치를 지원한다. 모호하면 에러와 후보 목록이 나오므로 임의로 고르지 말고 사용자에게 확인한다
- 멤버를 이름으로 찾는 것은 그 프로젝트의 멤버로 한정된다. 비멤버는 이메일이나 memberId 로 지정한다 — [post.md](references/post.md)
- 실패하면 [common.md](references/common.md) 의 에러 처리 표와 대조한다

## 파일 명령의 `--json` 스키마

`post file` 과 `wiki page file` 은 출력 처리 방식이 같고, 서버가 돌려주는 필드는 다를 수 있다.
한쪽 파싱 코드를 다른 쪽에 옮길 때 필드가 그대로인지 확인한다.

| 명령 | `--json` | `--quiet` |
| --- | --- | --- |
| `upload` | `post file upload` 는 `{"id": "<file-id>"}` 하나다.<br>`wiki page file upload` 는 이름과 크기를 함께 내려준다 | `id` |
| `download` | `{outputPath, fileName, size}` | `outputPath` |
| `download-all` | `{count, succeeded: [{path, fileName}], failed: [{fileId, error}]}` | — |
| `delete` | `{fileId, status: "deleted"}` | `fileId` |

`download-all` 은 일부만 실패해도 나머지를 계속 내려받고 **종료 코드 1** 을 반환한다.
성공과 실패를 갈라 처리해야 하므로 종료 코드만 보고 전체 실패로 판단하지 않는다.

`wiki page file upload --type inline_image` 는 `--json` 에 `markdownSnippet` 이 더 붙는다.
본문에 그대로 넣을 수 있는 markdown 이며, `general` 타입과 `--quiet` 에는 없다.

## 삭제 명령의 확인 동작

아래 삭제 명령은 같은 안전 확인 정책을 따른다.

| 명령 | 확인 | 자동화 |
| --- | --- | --- |
| `wiki page delete` | 있음 | `-y`, `--yes` |
| `post comment file delete` | 있음 | `-y`, `--yes` |
| `post file delete` | 있음 | `-y`, `--yes` |
| `wiki page file delete` | 있음 | `-y`, `--yes` |
| `post comment delete` | 있음 | `-y`, `--yes` |
| `wiki page comment delete` | 있음 | `-y`, `--yes` |
| `calendar event delete` | 있음 | `-y`, `--yes` |

- TTY 확인은 기본값이 아니오다.
- non-TTY에서 플래그가 없으면 설정 조회나 삭제 API 호출 전에 종료 코드 3으로 중단한다.
- 자동화에서는 `-y` 또는 `--yes`를 반드시 붙인다.

# 의도별 커맨드

자연어 요청을 커맨드로 옮길 때 해당 영역의 절만 본다.

## 설정

| 의도 | 커맨드 |
| --- | --- |
| 초기 설정 (대화형) | `dooray setup` |

## 프로젝트와 멤버

| 의도 | 커맨드 |
| --- | --- |
| 프로젝트 찾기 | `dooray project list --search <keyword>` |
| 개인 프로젝트 목록 | `dooray project list --type private` |
| 프로젝트 멤버 보기 | `dooray project members <project>` 또는 `dooray member list <project>` |
| 프로젝트 멤버 그룹 목록 | `dooray project groups <project>` |
| 프로젝트 태그 목록 | `dooray project tags <project>` — 프로젝트 코드가 `list`·`create`·`group` 과 같으면 `dooray project tags list <project>` |
| 태그 만들기 | `dooray project tags create <project> --name "<그룹>:<태그>" [--color <hex>]` — 그룹명 생략 가능 |
| 태그 그룹 속성 변경 | `dooray project tags group <project> "<그룹>" [--mandatory] [--select-one]` — 해제는 `--no-` 접두 |
| 프로젝트 템플릿 목록 | `dooray project templates <project>` |
| 멤버 상세 | `dooray member get <organizationMemberId>` (캐시 우회). 로그인한 나 자신은 `dooray member get me` |
| 멤버 소속(회사·부서·직책) | `dooray member get <organizationMemberId> --with-org` — `--json` 에는 `organization` 키가 붙는다. 못 채우면 멈춘다 |
| organization 전체 멤버 검색 | `dooray member search <keyword>` — 옵션은 [common.md](references/common.md) |

## 업무 조회와 생성

| 의도 | 커맨드 |
| --- | --- |
| 업무 목록 | `dooray post list <project>` — `--all` 로 모든 페이지를 이어 받는다. `--all-projects` 는 프로젝트 인자 없이 속한 공용·개인 프로젝트 전체를 같은 `--to`·`--from`·`--cc`·`--order` 로 본다. 멤버는 `me`·id·이메일만 받는다. `--exclude-closed` 는 완료를 뺀다. 캐시가 따뜻하면 호출 수는 프로젝트 수(기본 1페이지)다. 간격 기본 250ms, 동시 1, 상한 기본 80(`--max-calls`). 상한에 닿으면 모은 결과만 내고 종료 코드 6이다 |
| 태그로 필터링 | `dooray post list <project> --tag "<이름>"` — 반복 가능하고, 여러 번 주면 그 태그를 모두 가진 업무만 온다 |
| 사람으로 필터링 | `dooray post list <project> --from me` — 등록자 `--from`, 담당자 `--to`, 참조자 `--cc`. 옵션마다 한 명이고 `me`·id·이메일·이름을 받는다 |
| 하위 업무만 | `dooray post list <project> --parent <number>` — 이 프로젝트의 업무 번호다. `<project>/<number>` 와 postId 도 받는다 |
| 기간으로 필터링 | `dooray post list <project> --created 2026-09-01~2026-09-30` — 수정 기간은 `--updated`. `A~`, `"~B"`(따옴표 필수), `prev-7d` 도 받는다 |
| 정렬 바꾸기 | `dooray post list <project> --order -postUpdatedAt` — `createdAt`·`postUpdatedAt`·`postDueAt`, `-` 는 내림차순. 기본 `-createdAt` |
| 업무 검색 | `dooray post search <project> "<keyword>"` — projectId(15자리 이상 numeric) 를 넣으면 캐시를 우회한다 |
| 업무 상세 | `dooray post get <project> <number>` 또는 `dooray post get --id <postId>` — 일반 출력에는 태그가 이름으로 나온다 |
| 태그 이름까지 받기 | `dooray post get <project> <number> --json --with-tag-names` — `--json` 의 `tags[]` 에 `name` 을 채운다. 하나라도 못 채우면 멈춘다 |
| 업무 생성 | `dooray post create <project> --title "..." [--body "..." \| --body-file <path>]` — 담당자는 `--to <name\|email>`, 참조자는 `--cc`, 둘 다 여러 명 가능 |
| 템플릿으로 생성 | `dooray post create <project> --template <name\|id>` — 본문·담당자·태그가 채워지고 사용자 옵션이 우선한다 |
| 제목·본문 수정 | `dooray post edit <project> <number> --title "..." --body "..."` — 본문 전체를 바꾼다. 형식은 위 「본문 형식」 을 따른다 |
| 본문 일부만 수정 | `dooray post replace <project> <number> --old "..." --new "..."` — 긴 본문에서 몇 군데만 고칠 때 `edit` 대신 쓴다. 여러 줄은 `--old-file`/`--new-file`, 먼저 `--dry-run` 으로 확인. 규칙은 [post.md](references/post.md) |
| 완료 처리 (업무 상태를 완료로) | `dooray post done <project> <number>` |
| 워크플로우 변경 (업무 상태·진행 상태 변경) | `dooray post workflow <project> <number> <workflow>` |

## 본문 형식

업무와 댓글과 위키 페이지는 본문 형식이 `text/x-markdown` 이거나 `text/html` 이다.
`dooray post get ... --json` 의 `body.mimeType` 으로 확인한다.

`post edit`, `post comment edit`, `wiki page edit` 는 수정할 때 기존 형식을 그대로 유지한다.
그래서 **주는 본문의 형식이 기존과 다르면 `--mime-type` 을 반드시 함께 준다.**
빠뜨리면 마크다운 본문이 `text/html` 로 저장되어 웹에서 `## 제목` 과 표 구분자가 문자 그대로 보인다.

```bash
dooray post get <project> 42 --json | jq .body.mimeType    # "text/html"

# HTML 글에 마크다운 본문을 넣을 때
dooray post edit <project> 42 --body-file notes.md --mime-type text/x-markdown

# 본문은 그대로 두고 형식만 되돌릴 때
dooray post edit <project> 42 --mime-type text/html
```

값은 `text/x-markdown` 과 `text/html` 둘뿐이고 다른 값은 거부된다.
본문을 바꾸지 않고 형식만 바꾸면 CLI 가 본문을 변환하지 않는다는 경고를 stderr 로 낸다.

`post comment edit`, `wiki page edit`, `wiki page comment edit` 은 새 본문이 비었거나 공백뿐이면 저장하지 않고 종료 코드 3 으로 끝난다.
`post comment edit` 과 `wiki page edit` 은 새 본문에서 기존 첨부 표시가 빠지면 확인을 받고, TTY 가 아니면 중단한다.
의도해서 빼는 것일 때만 `--no-confirm` 을 준다.
`wiki page comment edit` 은 첨부 표시를 확인하지 않으므로 기존 댓글의 표시를 새 본문에 남긴다.

마크다운 본문의 표 칸에 체크박스나 목록을 넣는 방법은 [표 칸 안의 체크박스와 목록](references/post.md#표-칸-안의-체크박스와-목록)에 있다.

## 업무 메타 변경

자세한 동작은 [post.md](references/post.md) 를 읽는다.

| 의도 | 커맨드 |
| --- | --- |
| 참조자에 그룹 추가 | `dooray post edit <project> <number> --cc-group <code>` — 기존 참조자를 유지하고 추가한다 |
| 참조자 전체 교체 | `dooray post edit <project> <number> --cc-clear --cc <name>` |
| 담당자 전체 교체 | `dooray post edit <project> <number> --to-clear --to <name>` |
| 생성 시 그룹 참조자 | `dooray post create <project> --title "..." --cc-group <code>` |
| 상위 업무 지정·변경 | `dooray post edit <project> <number> --parent <ref>` — 해제는 지원하지 않는다 |
| 태그 추가 | `dooray post edit --id <postId> --tag <name>` (반복 가능, 중복 제거) |
| 태그 전체 교체 | `dooray post edit --id <postId> --tag-clear --tag <name>` |
| 태그 제거 | `dooray post edit --id <postId> --tag-remove <name>` |

태그를 붙인 뒤 들어갔는지 확인하려면 두 명령을 잇는다.

```bash
dooray post edit <project> <number> --tag "<이름>"
dooray post get <project> <number> --json --with-tag-names
```

`--with-tag-names` 없이 `--json` 만 주면 응답이 그대로 나와 태그에 `id` 만 들어 있다.

참조자·담당자 옵션만 지정하면 `$EDITOR`를 열지 않고 기존 제목·본문·태그를 보존한 채 참여자만 바꾼다.

그룹 지정(`--cc-group`, `--to-group`, `--mention-group`)은 15자리 이상 numeric 이면 ID 로, 그 외에는 code 부분일치로 찾는다.
`--cc-group`·`--to-group` 은 그 프로젝트 그룹 목록에 없는 ID(다른 프로젝트의 그룹)도 그대로 서버로 넘기고, 서버가 거부하면 그 메시지가 오류로 나온다. `--mention-group` 은 그룹 code 가 본문에 필요해 목록에 없는 ID 를 거절한다.

본문 형식이 `text/html` 이면 `--mention` 계열이 거절된다. 이유와 대처는 [mention-link.md](references/mention-link.md) 가 소유한다.

## 업무 댓글

| 의도 | 커맨드 |
| --- | --- |
| 댓글 조회 | `dooray post comment list <project> <number>` — 필터는 [comment.md](references/comment.md) |
| 최신 댓글 | `dooray post comment latest <project> <number>` (`-n <N>` 으로 개수 지정) |
| 단일 댓글 | `dooray post comment get <project> <number> <comment-id>` |
| 댓글 추가 | `dooray post comment add <project> <number> --body "..."` |
| 댓글 수정 | `dooray post comment edit <project> <number> <comment-id> --body "..."` — 형식은 위 「본문 형식」 을 따른다 |
| 댓글 삭제 | `dooray post comment delete <project> <number> <comment-id>` — `--json` 은 `{"commentId": "...", "status": "deleted"}` |
| 댓글 리액션 | `dooray post comment react <project> <number> <comment-id> --emoji +1` (`--remove` 로 떼기) — 저장된 웹 세션을 쓴다. API 키 방식에서도 테넌트 이름과 `dooray config set session-cookie -` 로 쿠키를 설정하면 된다. `+1`·`heart`·`pray` 같은 이름을 쓰고 별칭(`thumbsup`)은 거절된다. `--json` 은 `{"commentId": "...", "emoji": "+1", "status": "added"\|"removed"}`. 비공식 웹 API 라 예고 없이 막힐 수 있다 |

내부 ID 를 positional 자리에 넣으면 입력 오류가 나지만, 그 오류가 `--id` 를 쓴 완성 명령을 그대로 보여준다.
그 줄을 그대로 복사해 실행하면 되고, 자동화는 오류 출력을 읽어 재시도할 수 있다.

## 업무 첨부

`--json` 출력 스키마는 [post.md](references/post.md) 를 읽는다.

| 의도 | 커맨드 |
| --- | --- |
| 첨부 목록 | `dooray post file list <project> <number>` |
| 첨부 다운로드 | `dooray post file download <project> <number> <file-id>` — 저장 파일 경로를 정하려면 `--output-file <path>` (주면 `-o` 는 무시) |
| 첨부 일괄 다운로드 | `dooray post file download-all <project> <number>` — 첨부 목록과 본문에 삽입된 파일을 함께 받는다. 본문 쪽을 빼려면 `--no-inline` |
| 첨부 업로드 | `dooray post file upload <project> <number> <file-path>` |
| 첨부 삭제 | `dooray post file delete <project> <number> <file-id>` |
| 댓글 첨부 목록 | `dooray post comment file list <project> <number> <comment-id>` |
| 댓글 첨부 업로드 | `dooray post comment file upload <project> <number> <comment-id> <path>` — 댓글 본문이 `text/html` 이면 파일을 올리기 전에 종료 코드 3 으로 멈춘다 |
| 댓글 첨부 다운로드 | `dooray post comment file download <project> <number> <comment-id> <file-id>` — 저장 경로는 `--out <path>` 다. 다른 download 명령의 `-o, --output <dir>` 와 옵션 이름이 다르다. 저장 파일 경로를 정하려면 `--output-file <path>` (주면 `--out` 은 무시). `--json` 은 `{ outputPath, fileName, size }` |
| 댓글 첨부 삭제 | `dooray post comment file delete <project> <number> <comment-id> <file-id>` — 본문에서 그 파일의 참조를 찾지 못하면 본문도 파일도 건드리지 않고 종료 코드 3 으로 멈춘다 |

- 댓글 파일 업로드는 이미지 확장자면 이미지 마크다운을, 그 외에는 일반 링크를 만든다.
- `comment file list` 의 `출처` 열과 `--json` 항목은 [post.md](references/post.md) 의 「댓글 첨부 목록의 출처」 를 따른다.

## 위키

| 의도 | 커맨드 |
| --- | --- |
| 위키 목록 | `dooray wiki list` — `ID`, `Name`, `Project`, `Type` 네 열을 낸다. 이름은 `--search` 로 찾는다 |
| 이름으로 위키 찾기 | `dooray wiki list --search <keyword>` — 이름 부분 일치, 대소문자 무시, 전체 목록에서 찾는다 |
| 페이지 목록 | `dooray wiki pages <project>` |
| 페이지 트리 | `dooray wiki tree <project>` (`--depth N` 으로 상한, `--json` 은 flat) |
| 페이지 상세 | `dooray wiki page get --id <page-id>` — project 없이 조회된다. `<project> <page-id>` 와 `--url` 도 받는다 |
| 페이지 ID 로 바로 조회 | `wiki page edit`, `wiki page file`, `wiki page comment`, `wiki page delete` 도 `--id` 만으로 동작한다 |
| 페이지 생성 | `dooray wiki page create <project> --title "..." [--parent <page-id>] [--body "..."]` — `--parent` 를 생략하면 위키 home 아래에 만든다 |
| 페이지 제목 수정 | `dooray wiki page edit <project> <page-id> --title "..."` — `--id <page-id>` 와 `--url` 도 받는다 |
| 페이지 본문 수정 | `dooray wiki page edit <project> <page-id> --body "..."` 또는 `--body-file ./new.md` — `--id <page-id>` 와 `--url` 도 받는다. 형식은 위 「본문 형식」 을 따른다 |
| 페이지 본문 일부만 수정 | `dooray wiki page replace --id <page-id> --old "..." --new "..."` — 긴 본문에서 몇 군데만 고칠 때 `edit` 대신 쓴다. 규칙은 [wiki.md](references/wiki.md) |
| 페이지 에디터로 수정 | `dooray wiki page edit <project> <page-id>` — 플래그가 없으면 `$EDITOR` 가 열린다 |
| 페이지 이동 | `dooray wiki page move <project> <page-id> --parent <parent-page-id>` — `--parent` 는 필수다. 하위 페이지는 기본으로 함께 이동하고, `--no-children` 으로 페이지 하나만 옮긴다. `--to-wiki <project-or-wiki-id>` 로 다른 위키로 옮기며, `--first` 와 `--before <page-id>` 로 형제 사이 정렬을 바꾼다 |
| 페이지 삭제 | `dooray wiki page delete <project> <page-id>` — 하위 페이지는 삭제한 페이지의 부모 아래로 재부착되어 orphan 이 생기지 않는다 |
| 첨부 목록 | `dooray wiki page file list <project> <page-id>` — general 과 inline 을 합쳐 보여준다 |
| 첨부 업로드 | `dooray wiki page file upload <project> <page-id> --file <path> [--type inline_image]` |
| 첨부 다운로드 | `dooray wiki page file download <project> <page-id> --file-id <id> -o <dir>` — 저장 파일 경로를 정하려면 `--output-file <path>` (주면 `-o` 는 무시) |
| 첨부 일괄 다운로드 | `dooray wiki page file download-all <project> <page-id> -o <dir>` |
| 첨부 삭제 | `dooray wiki page file delete <project> <page-id> --file-id <id>` |
| 댓글 목록 | `dooray wiki page comment list <project> <page-id> [--latest N]` (최신순) |
| 최신 댓글 | `dooray wiki page comment latest <project> <page-id>` |
| 단일 댓글 | `dooray wiki page comment get <project> <page-id> <comment-id>` |
| 댓글 추가 | `dooray wiki page comment add <project> <page-id> --body "..."` (`$EDITOR` fallback) |
| 댓글 수정 | `dooray wiki page comment edit <project> <page-id> <comment-id> --body "..."` |
| 댓글 삭제 | `dooray wiki page comment delete <project> <page-id> <comment-id>` |

## 메일

| 의도 | 커맨드 |
| --- | --- |
| 메일 목록 | `dooray mail list` |
| 안 읽은 메일 | `dooray mail list --unread` |
| 제목 검색 | `dooray mail list --search "<keyword>"` |
| 메일 상세 | `dooray mail get <uid\|url\|mail-id>` — `mail list` 의 UID, 메일 웹 주소, 그 주소의 19자리 id 를 모두 받는다. 첨부가 있으면 1부터 시작하는 순번과 함께 목록을 보여 주고, `--json` 은 `attachments` 배열을 준다 |
| 메일 첨부 저장 | `dooray mail attachment <uid\|url\|mail-id> [--id <순번>]... [-o <dir>] [--force]` — 순번은 `mail get` 이 보여 준 값이고, 주지 않으면 모두 저장한다. 같은 이름의 파일이 있으면 그 첨부는 실패하고 `--force` 일 때만 덮어쓴다 |
| 메일 발송 | `dooray mail send --to "..." --subject "..." --body "..."` — 숨은참조는 `--bcc`, HTML 본문은 `--html`, 파일 첨부는 `--attach <path>...`, 보낸메일함 저장 생략은 `--no-save-sent` |
| 메일 답장 | `dooray mail reply <uid\|url\|mail-id> --body "..."` — HTML 본문은 `--html`, 파일 첨부는 `--attach <path>...`, 보낸메일함 저장 생략은 `--no-save-sent` |
| 저장된 인증정보 제거 | `dooray mail logout` (비대화형 환경은 `--yes`) |

답장하거나 메일 웹 주소로 원본을 고르거나 첨부를 저장할 때는 [mail.md](references/mail.md) 를 먼저 읽는다.

## 메신저

| 의도 | 커맨드 |
| --- | --- |
| 1:1 다이렉트 메시지 | `dooray messenger send --to "<id\|email>" --body "..."` — `--to` 는 ID 나 이메일만 받고 이름은 지원하지 않는다 |
| 대화방 메시지 | `dooray messenger channel-send --channel "<channelId\|이름>" --body "..."` — 이름으로는 자신이 속한 방만 찾는다 |
| 대화방 스레드 열기 | `dooray messenger thread-send --channel "<channelId\|이름>" --body "..."` — `--thread-body` 나 `--thread-body-file` 로 첫 메시지를 함께 보내고, `--log <log-id>` 로 이미 올라간 메시지에 연다 |
| 대화방 목록 | `dooray messenger channels [--type direct\|private\|me\|bot] [--search <이름>] [--since <날짜>] [--all]` — 수정 시각(updatedAt) 최신순, 보관·숨긴·`status` 가 `normal` 이 아닌 방은 `--all` 로 포함(빠진 방이 있으면 stderr 로 알림). `logs`·`channel-send` 에 넘길 channelId 를 여기서 찾는다 |
| 대화방 메시지 읽기 | `dooray messenger logs "<channelId\|이름>" [-n\|--count <개수>]` — 최근 N건(기본 20, 최대 1000). 표는 오래된 것이 위, 최신이 아래. 마지막 참조 열에 `파일 <fileId>`·`스레드(<댓글 수>) <channelId>` 가 잘리지 않고 나온다. 스레드 channelId 를 다시 `logs` 에 넣으면 스레드 댓글을 읽는다. 공식 API 문서에 없는 endpoint 라 예고 없이 막힐 수 있다 |
| 내가 보낸 메시지 | `dooray messenger my-messages [--channels <n>] [--per-channel <n>] [--since <날짜>] [--type direct\|private\|me\|bot]` — 최근 대화방(기본 5)에서 내가 보낸 메시지만 모은다. 방마다 최근 로그(기본 30, 최대 1000) 한 번. 기본 호출은 목록 1 + 로그 5, 내 정보 캐시가 없으면 +1 이라 6~7회다. 봇·웹훅은 뺀다. 간격 기본 250ms, 동시 1, 상한 기본 40. 로그 endpoint 는 공식 문서에 없다 |
| 스레드 답글 읽기 | `dooray messenger logs "<스레드 channelId>"` — 따로 `thread` 명령은 없다. 스레드 channelId 는 부모 대화방 `logs` 표의 참조 열 `스레드(<댓글 수>) <channelId>` 에서 얻는다. 표에 스레드가 있으면 stderr 에 이 명령을 알려 준다 |
| 메시지 리액션 | `dooray messenger react "<channel>" <messageId> --emoji +1` — `--remove` 로 내가 단 리액션을 뗀다. 저장한 웹 세션을 쓰며 공식 API 문서에 없는 경로라 예고 없이 막힐 수 있다 |
| 대화방 파일 받기 | `dooray messenger file download "<channelId\|이름>" <fileId> [-o <dir>] [--output-file <path>]` — 파일이 올라온 대화방을 준다(스레드의 파일은 스레드 channelId 나 부모 대화방 어느 쪽이든 된다). 공식 API 문서에 없는 endpoint 라 예고 없이 막힐 수 있다 |

대화방을 찾거나 `logs` 로 메시지·스레드를 읽거나 파일을 받거나 진행 상황을 스레드에 보고할 때는 [messenger.md](references/messenger.md) 를 먼저 읽는다.

## 활동 피드

| 의도 | 커맨드 |
| --- | --- |
| 최근 활동(알림) 목록 | `dooray stream list [--size <n>] [--unread]` — 최근 2주, 최신순. 업무·댓글(`event`)·위키·메일·일정 등 type 이 섞여 온다. 표는 시각, 타입, 작성자, 제목·내용 열이다 |
| 어느 시각 이후 활동만 | `dooray stream list --since <YYYY-MM-DD\|ISO8601\|prev-<N>d>` — 그 시각보다 오래된 페이지가 나오면 멈춘다 |
| 2주 치 전부 | `dooray stream list --all` — 빈 페이지가 올 때까지 넘긴다 |
| 다음 페이지 이어 받기 | `dooray stream list --before <cursor>` — 한 페이지만 받으면 다음 커서를 stderr 에 `다음 페이지: --before <cursor>` 로 알린다 |
| 변경 기록까지 함께 | `dooray stream list --with-changes` — 웹 방식만. 업무 상태 변경, 위키 활동, 일정 삭제 알림을 함께 낸다. `--json` 은 웹 응답 모양이고 `project` 원소는 공개 API 모양과 다를 수 있다. 옵션이 없으면 뺀 건수를 stderr 로 알린다 |
| 메일 ID 와 도착 시각 목록 | `dooray stream mail-index --since <YYYY-MM-DD\|ISO8601\|prev-<N>d>` — 웹 전용 명령(API 키 방식에서도 저장된 SESSION 쿠키로 실행). 시작 시각 이후 도착한 메일마다 `{id, createdAt, subject, folder{id, name}}` 를 낸다. `id` 는 웹 메일 ID(문자열), `createdAt` 은 IMAP `date` 와 같은 도착 시각이다. 시작 시각은 14일 안이어야 한다(아니면 3). 끝까지 읽지 못하면 stdout 을 비우고 0 이 아닌 코드로 끝난다. API 키 방식에서 쿠키가 없거나 만료되면 3 과 `dooray config set session-cookie -` 안내 |

- 한 페이지가 `--size` 보다 적게 와도 끝이 아니다. 끝까지 보려면 `--all` 이나 `--since` 를 쓴다.
- `--json` 은 API 의 원소를 그대로 배열로 낸다. 원소는 `{ "type": "post", "post": {...} }` 처럼 type 이름의 키에 모델이 들어 있고, 모델은 type 마다 다르다.
- 호출 한도(429)를 넘으면 종료 코드 6 으로 끝난다. 잠시 기다렸다 다시 부른다.

## 드라이브

| 의도 | 커맨드 |
| --- | --- |
| 폴더 목록 | `dooray drive list <project> --folder <id>` 또는 `dooray drive list '<drive-url>'` |
| 로컬 파일 올리기 | `dooray drive upload <project> --folder <id> --file receipt.pdf` |
| 파일·폴더 받기 | `dooray drive download --private <id> -o ./files` |
| 폴더 만들기 | `dooray drive mkdir <project> '영수증' --folder <id>` |
| 파일·폴더 이동 | `dooray drive move <project> <id> --to <folder-id>` |
| 휴지통으로 이동 | `dooray drive delete --private <id>` |
| 파일을 사람에게 공유 | `dooray drive share add <project> <file-id> --viewer <이름\|이메일>` (`--editor` 는 편집, `remove --member` 로 빼기, `list` 로 확인) — 저장된 웹 세션을 쓴다. API 키 방식에서도 `dooray config set session-cookie -` 로 쿠키를 설정하면 된다. 공식 API 문서에 없는 경로라 예고 없이 막힐 수 있다 |
| 파일 공유 링크 만들기 | `dooray drive link create <file-id>` (기본 조직 멤버, 7일. `--scope guest\|external`, `--expire 30d\|YYYY-MM-DD`). `list` 로 확인, `delete <file-id> <link-id> -y` 로 지우기. 프로젝트 관리자와 파일 생성자만 만들 수 있다 |

메일 첨부를 받은 뒤 드라이브에 올릴 때는 `mail attachment` 의 저장 경로를 `drive upload --file` 에 넘긴다. 같은 이름을 덮어쓸 의도가 확인됐을 때만 `--new-version` 을 붙인다.

## 캘린더

| 의도 | 커맨드 |
| --- | --- |
| 캘린더 목록 | `dooray calendar list` — `--quiet` 은 캘린더 id |
| 오늘 일정 | `dooray calendar event list` |
| 기간 일정 | `dooray calendar event list --from <일시> --to <일시>` — `YYYY-MM-DD` 또는 `2026-09-20T09:00:00+09:00` |
| 일정 상세 | `dooray calendar event get <calendar-id> <event-id>` — 두 id 가 모두 필요하다 |
| 일정 생성 | `dooray calendar event create <calendar> --title "..." --start <날짜\|일시> [--end ...] [--to <멤버...>]` — 캘린더는 id 나 이름, 날짜만 주면 종일 |
| 일정 수정 | `dooray calendar event edit <calendar> <event-id> [--title ...] [--start ... --end ...]` — 준 항목만 바뀐다. 반복 일정 회차 id 는 거부된다 |
| 일정 삭제 | `dooray calendar event delete <calendar> <event-id> [--scope this\|from-this\|all]` — 확인은 위 표를 따른다 |

일정을 조회하거나 만들기 전에 [calendar.md](references/calendar.md) 를 읽는다. 기간 해석과 조회 상한, 참석자를 확인하는 방법, 종일 일정의 `--end` 해석이 거기 있다.

## 옵션 이름

`post` 와 `wiki page` 모두 제목은 `--title` 이다.
`post create` 와 `post edit` 는 `--subject` 를 받지 않는다. 제목은 `--title` 로 준다.
`post list` 의 `--subject` 는 제목 키워드 필터다.

`--from`·`--to` 는 명령마다 뜻이 다르다.
`post list` 에서는 등록자·담당자 **멤버** 필터이고, `calendar event list` 에서는 조회 기간의 시작·끝 **날짜**다.
`calendar event create`·`edit` 의 `--to` 는 참석자이고, 일정 시각은 `--start`·`--end` 로 준다.
업무를 기간으로 필터링하려면 `post list` 의 `--created`(등록)·`--updated`(수정)를 쓴다.
