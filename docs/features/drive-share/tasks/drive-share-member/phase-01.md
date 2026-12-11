# Phase 01. 사람별 공유 명령과 테스트

**Execution profile**: standard

## 목표

`drive share add|remove|list` 를 웹 전용 명령으로 만든다. API 키 방식에서도 저장된 세션으로 파일을 사람에게 공유하고 확인하게 하려는 것이다.

**범위 외**: 공유 URL(REQ8~REQ11), 명령 참조 문서(phase 02).

## 컨텍스트

**요구사항**: REQ1, REQ2, REQ3, REQ4, REQ5, REQ6, REQ7

**근거 문서**: `docs/features/drive-share/spec.md`, `docs/features/drive-share/design.md`, `docs/adr/081-web-session-auth.md`

- 웹 전용 명령 선례: `src/commands/messenger/react.ts`(`sessionErrorInWebMode: true`), 테스트 `src/commands/messenger/react.test.ts`(fetch mock 으로 명령 전체 실행).
- 공개 구현의 웹 전용 오류 선례: `src/api/post/public.ts` 의 `addPostCommentReaction`.
- 드라이브 대상: `src/commands/drive/target.ts` 의 `driveTarget`, `src/resolvers/drive-target.ts`.
- 조직 이름 검색: `src/resolvers/member.ts` 의 `resolveOrganizationMember`.

## 의도 메모

- 저장은 두 목록 전체를 쓰므로 사람 찾기와 권한 확인을 모두 끝낸 뒤 한 번만 저장한다.
- 캘린더 참석자 해석의 동작과 문구는 바꾸지 않는다. 쪽 넘기기만 뽑아 함께 쓴다.

## 작업 항목

### 1. `src/api/drive/types.ts`, `web.ts`, `public.ts`

- `DriveShareEntry`(웹 원소 그대로), `DriveShareUsers {to, cc}`, `DriveFileShares {type, users, canShare, members: Record<id, {name, email}>}` 를 더한다. `type` 은 `content.type`(file, folder), `canShare` 는 `content.me.permissions` 에 `share` 가 있는지, `members` 는 `references.organizationMemberMap` 의 `name` 과 `emailAddress ?? externalEmailAddress` 다.
- `getDriveMemberIds` 의 경로 GET `/v2/wapi/drives/{driveId}` 는 개인 드라이브의 driveId 로 `content.members` 가 오는 것을 실측했다. 프로젝트 드라이브의 driveId 로도 오는지 실제 계정 읽기로 확인한다.
- `DriveClient` 에 `getDriveFileShares(driveId, fileId)`, `updateDriveFileShares(driveId, fileId, users)`, `getDriveMemberIds(driveId)` 를 더한다.
- 웹: GET 파일 조회, PUT 같은 경로 `{users}`, GET `/v2/wapi/drives/{driveId}` 의 `members`. 모두 `driveRequest` 로 감싼다.
- 공개: 세 메서드가 웹 전용 안내와 종료 코드 3 을 던진다.

### 2. `src/resolvers/member.ts`

- 쪽 넘기기를 `searchOrganizationMembersByName(client, name)` → `{ hits, truncated }` 로 뽑아 `resolveOrganizationMember` 가 쓰게 한다.
- `resolveShareMember(client, input)` → `{id, name, email}`: 15자리 이상 숫자는 상세 조회, `@` 가 들어 있으면(기존 `EMAIL_RE` 를 쓰지 않는다) `externalEmailAddresses` 검색 결과를 대소문자를 무시한 같음 비교로 한 번 더 비교한 정확일치(없으면 "조직 밖 메일 주소는 공유할 수 없음"), 그 밖은 이름 정확일치 하나, 없으면 부분일치 하나, 그 밖은 후보(이름, 이메일 열 명까지)와 함께 종료 코드 3. 상한에 닿으면 고르지 않는다.

### 3. `src/commands/drive/share-plan.ts`

순수 함수 `planShareChange(users, request)` 하나가 add(`{editors, viewers}`)와 remove(`{remove}`) 요청을 받아 다음 `users`, 바뀐 것 목록(추가, 이동 전후, 해제), 이미 공유됨과 공유되지 않음 목록을 낸다. 손대지 않는 원소는 받은 객체 그대로 둔다. 서로 다른 입력이 같은 멤버로 풀려 두 칸에 오면(예: `--viewer 홍길동 --editor hong@example.com`) 종료 코드 3 을 던진다.

### 4. `src/commands/drive/share.ts`, `index.ts`, `src/formatters/drive.ts`, `src/commands/web-support/drive.ts`, `src/commands/web-support.ts`

- `share add <fileId> [target] --editor/--viewer`(반복), `share remove <fileId> [target] --member`(반복), `share list <fileId> [target]`, 모두 `--private`.
- 설정을 읽기 전 검사: 권한 옵션 없음, 같은 입력이 두 칸, 드라이브 지정 없음은 종료 코드 3.
- `runWebOnlyCommand(command, run, { sessionErrorInWebMode: true })` 안에서 `driveTarget(client, { target, private, web: !useProjectCache })` → 조회 → (add, remove) 폴더면 3, 그다음 `canShare` 아니면 2 → 사람 찾기 → 계획 → 저장과 재조회 → 드라이브 멤버 안내.
- 출력: 바뀐 것은 stdout 한 줄씩, 안내는 stderr. `--json` 은 `{to, cc}`, `--quiet` 은 바뀐 멤버 id(list 는 멤버 원소의 id 만. 사람이 아닌 원소는 내지 않는다). list 표 머리 "전체 N명(편집 a, 보기 b)", 빈 안내.
- `driveWebOnlySupport` 를 만들어 `driveWebSupport` 에 펼치고 `WEB_ONLY_COMMANDS` 에 더한다. `src/commands/web-support.test.ts` 가 `docs/guide/setup.md` 의 드라이브 표와 대조하므로 그 표에 세 줄(지원하지 않는 옵션 없음)을 더한다.
- `--help` 에 웹 경로와 세션 쿠키를 쓴다는 것, `--editor` 는 웹 오피스 문서가 아니면 이름 바꾸기 권한이라는 것을 적는다.

### 5. 테스트

- `src/commands/drive/share-plan.test.ts`: 추가, 이동, 같은 권한, 해제, 공유되지 않음, 기존 원소 보존, 두 칸에 있던 사람.
- `src/resolvers/member.test.ts` 에 `resolveShareMember` 사례: 이메일, 조직 밖 이메일, 정확일치 우선, 부분일치 하나, 모호함, 못 찾음, 상한.
- `src/commands/drive/share.test.ts`: fetch mock 으로 명령 전체를 돈다. 테스트 이름은 한국어 시나리오다. 아래를 이름 있는 사례로 둔다.
  - REQ1: `--viewer` 와 `--editor` 를 반복하면 PUT 하나에 모두 담기고 stdout 에 한 줄씩. 권한 옵션이 없으면 설정을 읽지 않고 3.
  - REQ2: 한 사람을 못 찾으면 PUT 없이 3. 다른 입력이 같은 사람으로 풀려 두 칸이면 PUT 없이 3.
  - REQ3: 같은 권한이면 PUT 없이 stderr "이미 공유됨" 과 0. 다른 권한이면 이동 전후 한 줄. 드라이브 멤버면 PUT 이 나가고 stderr 안내. 드라이브 조회가 실패하면 공유는 성공하고 경고만.
  - REQ4: 빼면 PUT 본문에서 그 사람만 빠진다. 공유되지 않은 사람이면 PUT 없이 stderr "공유되지 않음" 과 0.
  - REQ5: 표 머리와 행, 빈 안내, 이름 없는 대상은 id 만, `share` 권한 없는 파일도 조회됨, `--json` 의 `{to, cc}`, `--quiet`.
  - REQ6: api-key 설정에서 `Cookie: SESSION` 으로 웹 경로를 부른다. 프로젝트 코드, `--private`, 드라이브 링크가 모두 동작. 드라이브 지정이 없으면 설정을 읽지 않고 3. 세션 없음과 만료는 3 과 설정 안내. `--help` 의 웹 경로 문구.
  - REQ7: `share` 권한이 없으면 PUT 없이 2. 없는 파일은 1. 저장 뒤 다시 조회가 실패하면 "저장했다" 문구.

## 검증

```bash
pnpm tsc --noEmit
pnpm vitest run src/commands/drive src/resolvers/member.test.ts src/commands/web-support.test.ts src/commands/doctor.test.ts src/architecture.test.ts
pnpm test
```

## 변경 파일

| 파일 | 변경 |
|---|---|
| `src/api/drive/types.ts` | 수정 |
| `src/api/drive/web.ts` | 수정 |
| `src/api/drive/public.ts` | 수정 |
| `src/resolvers/member.ts` | 수정 |
| `src/resolvers/member.test.ts` | 수정 |
| `src/commands/drive/share-plan.ts` | 신규 |
| `src/commands/drive/share-plan.test.ts` | 신규 |
| `src/commands/drive/share.ts` | 신규 |
| `src/commands/drive/share.test.ts` | 신규 |
| `src/commands/drive/index.ts` | 수정 |
| `src/formatters/drive.ts` | 수정 |
| `src/commands/web-support/drive.ts` | 수정 |
| `src/commands/web-support.ts` | 수정 |
| `docs/guide/setup.md` | 수정 (드라이브 지원 표 세 줄) |
| `src/commands/command-trees.test.ts` | 수정 (drive 하위 명령에 share 추가) |
