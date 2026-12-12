# 드라이브 파일 공유 기술 설계

[스펙](spec.md)의 PR 1(사람별 공유)과 PR 2(공유 URL, REQ8 부터 REQ11)를 설계한다. 공유 URL 은 [공유 URL](#공유-url) 절이 다룬다.

## 요구사항 연결

| ID | 해결 방법 |
| --- | --- |
| REQ1 | `drive share add` 가 사람을 모두 찾은 뒤 공유 계획을 세우고, 바뀐 것이 있을 때만 웹 파일 수정 경로로 두 목록 전체를 한 번 쓴다 |
| REQ2 | `resolvers/member.ts` 의 새 함수 `resolveShareMember` 가 조직 멤버 검색으로 사람을 찾는다. 이름 검색의 쪽 넘기기는 캘린더의 `resolveOrganizationMember` 와 함께 쓰도록 뽑는다. 하나라도 못 찾으면 쓰기 전에 멈춘다 |
| REQ3 | 순수 함수 `planShareChange` 가 기존 목록에서 사람을 빼고 새 칸에 넣는다. 같은 칸이면 바꾸지 않는다. 드라이브 멤버는 드라이브 조회의 멤버 목록과 대조해 stderr 로 알린다 |
| REQ4 | `drive share remove` 가 같은 계획 함수로 사람을 빼고 같은 경로로 쓴다 |
| REQ5 | `drive share list` 가 웹 파일 조회의 `users` 와 `references.organizationMemberMap` 으로 표를 만든다 |
| REQ6 | 세 명령을 웹 전용 명령으로 등록하고 `runWebOnlyCommand(..., { sessionErrorInWebMode: true })` 안에서 실행한다. 그래서 두 인증 방식 모두 세션이 없거나 만료되면 `dooray config set session-cookie -` 안내와 종료 코드 3 이다(`messenger react` 와 같다). 드라이브 지정은 기존 `driveTarget` 에 `web: !useProjectCache` 를 넘겨 API 키 방식에서 프로젝트 캐시를 건너뛴다(ADR-081). 지정이 없으면 설정을 읽기 전에 종료 코드 3 이다 |
| REQ7 | 파일 조회의 `me.permissions` 에 `share` 가 없으면 add, remove 는 쓰기 전에 종료 코드 2 다. 없는 파일은 기존 드라이브 오류 변환(`-100201`, 404)이 종료 코드 1 로 바꾼다 |
| REQ8 | `drive link create` 가 범위와 만료를 API 호출 전에 검사해 공식 값으로 바꾸고, 계약의 `createDriveSharedLink` 로 만든 뒤 링크 하나를 공개 API 모양으로 받아 낸다 |
| REQ9 | `drive link list` 가 `listDriveSharedLinks(valid)` 로 링크를 모두 받아 표로 낸다. `--expired` 면 `valid=false` 다 |
| REQ10 | `drive link delete` 가 ADR-036 의 `authorizeDeletion` 으로 확인한 뒤 `deleteDriveSharedLink` 를 부른다 |
| REQ11 | 공개 구현은 공식 shared-links 경로, 웹 구현은 같은 꼴의 `/v2/wapi` 경로를 부르고 응답을 공개 API 모양으로 옮긴다. 권한 거절은 두 구현 모두 기존 드라이브 오류 변환으로 종료 코드 2 다 |

## 책임과 경계

| 자리 | 맡는 일 |
| --- | --- |
| `api/drive/types.ts` | 공유 조회, 공유 저장, 드라이브 멤버 조회의 계약과 DTO |
| `api/drive/web.ts` | 웹 경로 호출과 응답 변환. 오류 변환은 기존 `driveRequest` 를 쓴다 |
| `api/drive/public.ts` | 세 메서드 모두 웹 전용이라는 오류(종료 코드 3)를 던진다. `post comment react` 와 같은 자리다 |
| `resolvers/member.ts` | `resolveShareMember` 가 이름, 이메일, 멤버 id 를 조직 멤버 하나로 푼다. 이름 검색 쪽 넘기기는 `searchOrganizationMembersByName` 으로 뽑아 캘린더와 함께 쓴다. 캘린더의 동작과 문구는 바꾸지 않는다 |
| `commands/drive/share-plan.ts` | 현재 공유 목록과 요청으로 다음 목록, 바뀐 것, 안내를 계산하는 순수 함수 |
| `commands/drive/share.ts` | `share add|remove|list` 명령. 입력 검사, 대상 지정, 조합, 출력 |
| `commands/web-support/drive.ts`, `commands/web-support.ts` | `driveWebOnlySupport` 를 만들어 `driveWebSupport` 에 펼치고 `WEB_ONLY_COMMANDS` 에 더한다. 둘 중 하나가 빠지면 `guardWebCommand` 나 `runWebOnlyCommand` 가 명령을 막는다 |
| `formatters/drive.ts` | `share list` 의 표 |
| 문서 | `docs/api/web-endpoints/drive.md` 에 실측한 경로, `skills/dooray-cli/references/drive.md` 와 `docs/guide/drive.md` 에 명령 설명 |

캐시를 바꾸지 않으므로 `services/` 를 거치지 않는다. 공유 대상은 어느 캐시에도 없다.
명령 파일은 드라이브 영역 안에만 있고 다른 명령 영역을 가져오지 않는다.

## 인터페이스와 데이터

웹 경로는 2026-12-11 에 웹 화면 코드와 읽기 호출로 확인했다. 기록의 원본은 [드라이브 웹 경로](../../api/web-endpoints/drive.md)다.

| 동작 | 웹 요청 | 쓰는 응답 |
| --- | --- | --- |
| 공유 조회 | GET `/v2/wapi/drives/{driveId}/files/{fileId}` | `result.content.users.{to,cc}`, `result.content.me.permissions`, `result.references.organizationMemberMap` |
| 공유 저장 | PUT `/v2/wapi/drives/{driveId}/files/{fileId}` 본문 `{users:{to,cc}}` | 성공 헤더. 저장 뒤 상태는 다시 조회해서 얻는다 |
| 드라이브 멤버 | GET `/v2/wapi/drives/{driveId}` | `result.content.members[].organizationMemberId` |
| 사람 찾기 | 기존 `searchMembers` (GET `/v2/wapi/members`) | `name` 은 부분일치, `externalEmailAddresses` 는 대소문자를 가리지 않는 정확일치 |

- `to`, `cc` 의 원소는 `{type:"member", member:{organizationMemberId}}` 다. 웹 화면도 같은 꼴로 저장한다.
- 계약의 `DriveFileShares` 는 `users`(웹 원소 그대로), `canShare`, 멤버 id 별 `{name, email}` 표를 담는다. `--json` 은 `users` 를 그대로 낸다(스펙 DECISION7).
- 저장할 때 손대지 않는 원소는 받은 객체 그대로 다시 보낸다. 사람이 아닌 원소가 있어도 지우지 않으려는 것이다.
- 명령 꼴은 스펙대로 `<fileId> [target]` 이다. 두 번째 인자는 프로젝트 코드나 드라이브 링크이고, `--private` 면 생략한다. 기존 드라이브 명령은 드라이브 지정이 앞이지만 스펙이 확인받은 꼴을 따른다.
- 사람 입력의 해석은 이 순서다. 15자리 이상 숫자는 멤버 id(`share list --quiet` 출력을 다시 넣을 수 있게), `@` 가 있으면 이메일 정확일치, 그 밖은 이름이다.
- 이름 검색은 한 글자로 수백 명이 맞는다. 캘린더와 같이 100명씩 다섯 쪽까지 받는다. 이름 정확일치가 한 명이면 고르고, 정확일치가 없고 부분일치가 한 명이면 고른다. 그 밖은 모호함으로 멈춘다. 상한에 닿으면 보지 못한 쪽에 같은 이름이 있을 수 있어 고르지 않고 모호함으로 멈춘다.
- 못 찾은 문구는 스펙 DECISION18 을 따른다. 이름은 "조직에서 찾을 수 없음", 이메일은 "조직 밖 메일 주소는 공유할 수 없음" 이다.
- 후보 목록은 이름과 이메일을 열 명까지 보이고 나머지는 수만 적는다.
- `--viewer`, `--editor`, `--member` 는 반복할 수 있다. 같은 사람이 같은 칸에 두 번 오면 한 번으로 친다. 두 입력이 서로 다른 칸에서 같은 사람으로 풀리면 쓰기 전에 종료 코드 3 이다. 입력 문자열이 같으면 설정을 읽기 전에 막는다.
- 서버 데이터에 한 사람이 두 칸에 있으면 add 는 요청한 칸 하나만 남기고, remove 는 두 칸에서 모두 뺀다.
- 폴더 id 를 받으면 add, remove 는 쓰기 전에 종료 코드 3 이다. 권한 확인보다 먼저 본다. 폴더 공유는 스펙의 범위 밖이다.
- 사람이 아닌 원소는 `share list` 표에 종류를 이름 칸에 적어 보이고 전체 인원수에 넣는다. `--quiet` 에는 내지 않는다.

명령 흐름:

```
입력 검사(권한 옵션, 같은 값의 두 칸, 드라이브 지정) ─ 실패면 설정도 읽지 않고 종료 코드 3
runWebOnlyCommand ─ 세션 없음이나 만료면 종료 코드 3
  driveTarget → 공유 조회(없는 파일 1) → 권한 확인과 폴더 거절(add, remove 만, 2 와 3)
  → 사람 찾기(실패 3) → planShareChange(두 입력이 같은 사람이고 칸이 다르면 3)
  → 바뀐 것이 있으면 저장 후 다시 조회 → 드라이브 멤버 안내(추가한 사람이 있을 때만 드라이브 조회)
출력
```

## 실패와 일관성

- 저장은 두 목록 전체를 쓰므로, 조회와 저장 사이에 다른 사람이 공유를 바꾸면 그 변경을 덮는다. 웹 화면도 같은 방식이고 버전 조건을 보내지 않는다. CLI 는 조회 직후 바로 저장해 틈을 줄인다.
- 사람 찾기와 권한 확인을 모두 마친 뒤 한 번만 저장한다. 그래서 일부만 공유되는 경우가 없다(스펙 DECISION9).
- 저장이 실패하면 기존 드라이브 오류 변환을 따른다. 권한 거절은 종료 코드 2, 없는 파일은 1 이다.
- 바뀐 것이 없으면 저장을 부르지 않는다. 같은 명령을 다시 불러도 쓰기가 나가지 않는다. 이때 `--json` 은 처음 조회한 `{to, cc}` 를 낸다.
- 저장 뒤 다시 조회가 실패하면 "공유는 저장했고 저장 뒤 상태를 읽지 못했다" 는 문구로 원래 종료 코드를 낸다(`drive delete` 의 부분 실패와 같은 꼴). 드라이브 멤버 조회가 실패하면 안내만 건너뛰고 stderr 에 경고한다.
- 권한 확인을 사람 찾기보다 먼저 해, 권한이 없는 파일에서 검색 호출을 하지 않고 종료 코드 2 가 다른 오류에 가려지지 않게 한다.

## 검증 전략

- 계획 함수: 추가, 권한 이동, 같은 권한, 해제, 공유되지 않은 사람 해제, 기존 대상 보존을 단위 테스트로 본다.
- resolver: 이메일 일치, 조직 밖 이메일, 이름 정확일치 우선, 부분일치 하나, 모호함, 못 찾음을 `MemberClient` mock 으로 본다.
- 명령: `fetch` 를 mock 으로 바꿔 명령 전체를 돈다. 요청 경로와 PUT 본문, 출력, 종료 코드(2, 3, 1)와 세션 쿠키 사용, 일부 못 찾으면 PUT 이 없는 것, `--help` 의 웹 경로 안내를 본다.
- 기존 캘린더 참석자 테스트는 고치지 않고 통과해야 한다. 쪽 넘기기를 뽑은 것이 동작을 바꾸지 않았다는 근거다.
- 실제 계정: 공유 조회는 읽기 호출로 본다. 사용자 결정(2026-12-11)으로 추가와 해제의 쓰기 실측은 하지 않는다. 저장 경로와 본문은 웹 화면 코드로만 확인한 것으로 남는다.

## 결정

| ID | 결정 | 답 | 누가 | 근거 |
| --- | --- | --- | --- | --- |
| DECISION1 | 계약 자리 | 드라이브 계약에 세 메서드를 더하고 공개 구현은 웹 전용 오류를 던진다 | 작성자 | `post comment react` 가 같은 방식이다. 명령은 `runWebOnlyCommand` 의 웹 클라이언트만 쓴다 |
| DECISION2 | 저장 뒤 상태 | 저장 응답을 해석하지 않고 다시 조회한다 | 작성자 | 웹 화면도 저장 뒤 다시 조회한다. 저장 응답 모양은 실측하지 않았다 |
| DECISION3 | 이름 검색 범위 | 캘린더와 같은 쪽 넘기기(100명씩 다섯 쪽)를 함께 쓰고, 상한에 닿으면 고르지 않는다 | 작성자 | 한 글자 검색이 수백 명을 낸다. 보지 못한 쪽에 같은 이름이 있으면 틀린 사람에게 공유한다 |
| DECISION4 | 사람 아닌 원소 | 그대로 다시 보낸다 | 작성자 | 스펙 REQ3 의 "그 밖의 기존 공유 대상은 그대로 남는다" 를 지킨다 |
| DECISION5 | 이름과 이메일의 원본 | 파일 조회의 `organizationMemberMap` 을 쓰고 없으면 멤버 id 만 보인다 | 작성자 | 호출을 더하지 않는다. 스펙 DECISION24 와 같다 |
| DECISION6 | 위치 인자 순서 | 스펙대로 `<fileId> [target]` | 작성자 | 스펙의 인수 조건이 이 꼴로 확인받았다. 기존 드라이브 명령과 순서가 다르다는 점은 도움말 예시로 보인다 |
| DECISION7 | 세션 오류 | 두 방식 모두 종료 코드 3 과 설정 안내 | 작성자 | 스펙 REQ6 의 문구와 `messenger react` 선례를 따른다 |
| DECISION8 | 멤버 id 입력 | 받는다 | 작성자 | `share list --quiet` 출력을 다시 넣는 쓰임이 있고 기존 resolver 도 받는다 |
| DECISION9 | 쓰기 실측 | 하지 않는다. 단위 테스트와 읽기 실측으로 PR 을 낸다 | 사용자 2026-12-11 | 실제 동료에게 공유 알림이 갈 수 있다. 저장 경로는 웹 화면 코드로 확인했다 |

## 공유 URL

PR 2 의 설계다. 공식 경로는 2026-12-12 에 공식 문서로, 웹 경로는 같은 날 웹 화면 코드와 읽기 호출로 확인했다.

### 책임과 경계

| 자리 | 맡는 일 |
| --- | --- |
| `api/drive/types.ts` | `DriveSharedLink`(공개 API 단건 조회 모양)와 계약 메서드 `createDriveSharedLink`, `listDriveSharedLinks`, `deleteDriveSharedLink` |
| `api/drive/public.ts` | 공식 shared-links 경로 호출. 생성 응답은 id 만 주므로 단건 조회로 링크를 채운다 |
| `api/drive/web.ts` | 웹 shared-links 경로 호출과 공개 API 모양으로의 변환 |
| `commands/drive/link-options.ts` | `--scope`, `--expire` 를 공식 값과 시각으로 바꾸는 순수 함수 |
| `commands/drive/link.ts` | `link create|list|delete` 명령. 입력 검사, 대상 지정, 확인, 출력 |
| `commands/web-support/drive.ts` | 세 명령을 웹 방식에서도 제공하는 명령(`driveWebSupport`)에 더한다. 웹 전용 명령이 아니다 |
| `formatters/drive.ts` | 링크 목록 표와 생성 결과 |

### 인터페이스와 데이터

| 동작 | 공식 API | 웹 요청 |
| --- | --- | --- |
| 생성 | POST `/drive/v1/drives/{driveId}/files/{fileId}/shared-links` 본문 `{scope, expiredAt}`. 응답 `result.id` | POST `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links` 본문 `[{scope, expiredAt, part: "file", accessPermission: {restricted: {departmentIds: [], memberIds: []}}}]` |
| 단건 조회 | GET `.../shared-links/{linkId}` | 쓰지 않는다 |
| 목록 | GET `.../shared-links?valid=`. 원소에 만료 시각이 없어 링크마다 단건 조회로 채운다 | GET `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links?valid=&page=&size=`. `result.contents`, `result.totalCount` |
| 삭제 | DELETE `.../shared-links/{linkId}` | DELETE `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links/{linkId}` |

- `DriveSharedLink` 는 `{id, sharedLink, scope, createdAt?, expiredAt?, creator?}` 다. `--json` 은 이 모양을 그대로 낸다.
- 공식 목록 원소는 `{id, sharedLink, scope}` 뿐이다(2026-12-12 공식 문서와 읽기 실측). 그래서 공개 구현의 목록은 링크마다 단건 조회를 부른다. 공식 시각은 초 단위 UTC(`2025-12-14T14:59:59Z`)다.
- 웹 원소는 `createOrganizationMemberId` 를 `creator.organizationMemberId` 로, 경로만 오는 `sharedLink` 를 웹 주소(웹 origin + 경로)로, `+09:00` 시각을 초 단위 UTC 로 옮긴다. 같은 링크를 두 방식으로 읽어 주소와 id 가 같은 것을 확인했다. `part`, `serviceType`, `drive`, `file` 같은 웹 필드는 뺀다.
- 웹 화면은 생성 응답을 쓰지 않고 목록을 다시 읽는다. 쓰기를 실측하지 않아 응답 모양을 모르므로, 웹 구현은 생성 전후의 유효 링크 목록을 비교해 새 링크 하나를 찾는다. 하나로 정해지지 않으면 "링크는 만들었고 주소를 찾지 못했다" 를 알리고 종료 코드 1 이다.
- 명령 꼴은 기존 드라이브 명령과 같다(스펙 DECISION16). `create <targetOrId> [fileId]`, `list <targetOrId> [fileId]`, `delete <targetOrId> <fileIdOrLinkId> [linkId]` 다. 인자가 하나 더 있으면 첫 인자가 드라이브 지정이다. 파일과 드라이브는 기존 `driveFile` 로 찾는다. 그래서 API 키 방식은 파일 id 만으로 되고, 웹 방식은 드라이브 지정이 없으면 설정을 읽은 뒤 종료 코드 3 이다.
- `--expire` 의 기간은 지금부터 N일 뒤 같은 시각, 날짜는 그날 로컬 23:59:59 다. 보낼 때는 로컬 오프셋을 붙인 ISO 8601(`2026-12-19T23:59:59+09:00`)로 쓴다. 웹 화면도 같은 꼴로 보낸다.
- 출력은 세 모드다. 생성은 표 대신 주소, 범위, 만료, id 를 한 줄씩, `--quiet` 은 주소다. 목록은 id, 주소, 범위, 만료 시각 표이고 `--json` 은 링크 배열, `--quiet` 은 링크 id 다(`delete` 에 다시 넣는 값). 삭제는 `--json` 이 `{id, deleted}`, `--quiet` 이 링크 id 다. 시각은 로컬 시각으로 보인다.
- 링크 삭제 확인 문구에는 링크 id 를 쓴다. 확인 전에 링크를 조회하지 않는다. non-TTY 에서 `-y` 가 없으면 설정을 읽기 전에 종료 코드 3 이다(`drive delete` 와 같이 `guardWebCommand` 가 설정을 열지 않는다).

명령 흐름:

```
입력 검사(--scope, --expire) ─ 실패면 설정도 읽지 않고 종료 코드 3
driveFile ─ 드라이브와 파일 확인(없는 파일 1)
  create: createDriveSharedLink → 링크 하나
  list:   listDriveSharedLinks(valid)
  delete: deleteDriveSharedLink
출력

delete 만 driveFile 앞에서 확인(authorizeDeletion)을 받는다. 그래서 non-TTY 거절과 사용자 취소는 설정을 읽지 않는다.
```

### 실패와 일관성

- 권한 거절(403, 드라이브 권한 결과 코드)은 기존 드라이브 오류 변환으로 종료 코드 2 이고, 명령이 "공유 링크는 프로젝트 관리자와 파일 생성자만 만들고 지울 수 있다" 는 안내를 붙인다. shared-links 경로가 HTTP 200 본문의 권한 결과 코드를 쓰는지는 쓰기를 실측하지 않아 확인하지 못했다.
- 공개 구현에서 생성은 됐고 단건 조회가 실패하면 "링크는 만들었고 링크 정보를 읽지 못했다" 와 링크 id 를 알리고 원래 종료 코드를 낸다(`drive delete` 의 부분 실패와 같은 꼴).
- 만료 상한은 검사하지 않고 서버 오류를 그대로 전한다(스펙 DECISION23). 조직 정책이 비밀번호를 요구해 서버가 거절해도 그대로 전한다. 비밀번호는 공식 API 에 없다.

### 검증 전략

- 순수 함수: 범위 세 값과 잘못된 값, 기간(`7d`, `0d`, 숫자가 아닌 값), 날짜(오늘, 지난 날, 형식 오류)를 고정 시각으로 본다.
- 클라이언트: 공개 구현의 생성 뒤 단건 조회, 목록의 `valid` 값, 웹 구현의 배열 본문과 전후 비교, 응답 변환을 `fetch` mock 으로 본다.
- 명령: 출력 세 모드, 잘못된 입력이 API 호출 전에 종료 코드 3 인 것, 삭제의 non-TTY 거절과 `-y`, 권한 거절이 종료 코드 2 인 것을 본다.
- 실제 계정: 목록만 두 방식의 읽기 호출로 보고 `--json` 필드를 비교한다. 생성과 삭제는 사용자 결정(2026-12-11)으로 실측하지 않는다.

### 결정

| ID | 결정 | 답 | 누가 | 근거 |
| --- | --- | --- | --- | --- |
| DECISION10 | 생성의 `--json` 과 출력 | 생성 뒤 받은 링크 하나를 공개 API 단건 조회 모양으로 낸다 | 사용자 2026-12-12 | 공식 생성 응답은 id 만 있어 주소, 범위, 만료를 낼 수 없다. 스펙 REQ8 을 단건 조회 `result` 로 고쳤다 |
| DECISION11 | 웹 생성 뒤 링크 찾기 | 생성 전후 유효 목록을 비교한다 | 작성자 | 웹 화면도 생성 응답을 쓰지 않고 목록을 다시 읽는다. 쓰기 응답은 실측하지 않았다 |
| DECISION12 | 위치 인자 순서 | 기존 드라이브 명령과 같이 드라이브 지정이 앞이고 생략할 수 있다 | 작성자 | 스펙 DECISION16 이 기존 드라이브 명령과 같은 규칙을 정했다. 공유 명령과 달리 API 키 방식에서 드라이브 지정이 선택이다 |
| DECISION13 | 웹 방식 지원 | 웹 전용이 아니라 두 방식 모두 제공하는 명령으로 등록한다 | 작성자 | 스펙 REQ11 이 API 키 방식에 공식 API 를 쓰게 정했다 |
