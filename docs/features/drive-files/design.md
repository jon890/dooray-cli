# 드라이브 파일 명령 기술 설계

스펙: [드라이브 파일 조회와 업로드, 다운로드, 정리](spec.md). 결정 이유는 [ADR-086](../../adr/086-drive-files.md) 이 갖는다.

아직 없는 새 파일의 경로는 문서 경로 검사(`scripts/check-doc-paths.mjs`)에 걸리지 않게 `src/` 를 빼고 적는다. 있는 파일은 `src/` 부터 적는다.

## 실측 요약

2026-12-01 한 계정으로 공식 API(API 키)와 웹 경로(로그인된 브라우저 탭 안의 `fetch`)를 불렀다.
쓰기는 프로젝트 드라이브와 개인 드라이브의 최상위에 만든 확인용 빈 폴더 안에서만 했다.
웹 경로는 쿠키를 Node 에서 붙여 부르지 못했다(저장된 SESSION 이 만료). 경로와 응답 모양은 브라우저 탭에서 확인했고, SESSION 쿠키 하나만으로 통하는지는 확인하지 못했다.

| 동작 | 공식 API | 웹 경로 |
| --- | --- | --- |
| 드라이브 id 찾기 | `GET /project/v1/projects/{projectId}` 의 `drive.id`. 개인 드라이브의 프로젝트 id 도 같다 | `GET /v2/wapi/drives/{projectId}` 의 `result.content.id`. 개인 드라이브도 같다 |
| 개인 드라이브 찾기 | `GET /drive/v1/drives?type=private` (`projectId` 만 주면 무시하고 개인 드라이브를 준다) | `GET /v2/wapi/drives` 에서 `type: "private"` |
| 최상위 폴더 찾기 | `GET /drive/v1/drives/{driveId}/files?type=folder&subTypes=root,trash` | `GET /v2/wapi/drives/{driveId}/files?type=folder&subTypes=root` |
| 목록 | `GET /drive/v1/drives/{driveId}/files?parentId=&page=&size=`. `totalCount` 는 전체 수 | `GET /v2/wapi/drives/{driveId}/files?parentId=&page=&size=` → `result.{totalCount, contents}` |
| 메타 | `GET /drive/v1/drives/{driveId}/files/{id}?media=meta`, 드라이브 없이 `GET /drive/v1/files/{id}?media=meta`(응답에 `driveId` 포함, `parentFile` 없음) | `GET /v2/wapi/drives/{driveId}/files/{id}`. 드라이브 없이 찾는 경로는 찾지 못했다(`*` 자리 넣기, 검색 경로 모두 실패) |
| 업로드 | `POST /drive/v1/drives/{driveId}/files?parentId=` multipart `file` → 307 → 파일 서버 | `POST /drive/v1/uploads/{driveId}?parentId=` multipart `file` → `result.content` |
| 새 버전 | `PUT /drive/v1/drives/{driveId}/files/{id}?media=raw` multipart → 307 → `result.{id, version}` | `POST /drive/v1/uploads/{driveId}/{id}/update` multipart → `result.content.{id, version}`(`id` 가 JSON 숫자) |
| 다운로드 | `GET .../files/{id}?media=raw` → 307 → 파일 서버. 폴더 id 면 `폴더 이름.zip` | `GET /drive/v1/downloads/{driveId 또는 projectId}/{id}`. 폴더 id 면 zip |
| 폴더 만들기 | `POST .../files/{folderId}/create-folder` `{name}` → `result.id` | `POST /v2/wapi/drives/{driveId}/files/{folderId}/create-folder` `{name}` → `result.content.id` |
| 이동 | `POST .../files/{id}/move` `{destinationFileId}` | 같은 경로가 `/v2/wapi/drives/...` 아래에 있고 본문이 같다 |
| 휴지통 | 이동의 `destinationFileId` 를 `"trash"` 로 | 같다 |
| 영구 삭제 | `DELETE .../files/{id}`. 휴지통 안의 것만 | `DELETE /v2/wapi/drives/{driveId}/files/{id}` |

실측에서 본 서버 동작:

- 같은 폴더 안 이름은 파일과 폴더를 통틀어 하나뿐이다. 대소문자만 다른 이름, NFD 로 쓴 같은 한글 이름, 같은 이름의 파일과 폴더를 모두 거절했다. 공식 API 는 HTTP 409 `Duplicate request.`, 웹 경로는 HTTP 200 에 `isSuccessful: false` 다.
- 같은 이름 파일이 있는 폴더로 파일을 옮기면 오류 없이 목적지 파일의 새 버전으로 합쳐지고 옮긴 파일 id 가 사라진다. 공식 API 와 웹 경로가 같다.
- 다른 드라이브의 폴더로 옮기면 `isSuccessful: false` (`Request not found.`), 폴더를 자기 안으로 옮기면 `MOVE_POLICY_ERROR_MOVE_TARGET_ERROR` 다. 둘 다 HTTP 200 이다.
- 영구 삭제는 드라이브 권한 `delete` 가 있어야 한다. 프로젝트 드라이브의 일반 멤버(권한 `update`, `read`, `register`)는 휴지통 이동은 되고 영구 삭제는 HTTP 200 에 `isSuccessful: false` (`No access authority.`)였다. 개인 드라이브는 영구 삭제가 됐다. 휴지통에 없는 파일의 영구 삭제도 같은 오류였다.
- 폴더를 휴지통에 보내면 그 안의 파일도 함께 간다. 메타의 `parentFile.path` 가 `trash` 가 된다.
- 없는 파일 id 의 메타는 공식 API 가 HTTP 500 을, 웹 경로가 `isSuccessful: false`(`요청한 내용을 찾을 수 없습니다.`)를 준다.
- 구현 PR 1에서 API 키로 드라이브 미지정 파일 메타의 `driveId` 를 확인했다. 빌드한 CLI로 없는 폴더 조회와 없는 파일 다운로드는 각각 종료 코드 1을 확인했다. 저장된 SESSION만 붙인 Node 목록 요청은 401이어서 웹 전송은 실제 계정에서 확인하지 못했다.
- 구현 PR 2에서 빌드한 CLI로 개인 드라이브의 폴더 생성과 충돌, 일반 이동과 새 버전 합치기, 휴지통 이동과 영구 삭제를 확인했다. 없는 폴더 ID를 생성의 부모나 이동의 목적지에 넣었을 때의 결과도 종료 코드 1이었다.
- 버전은 0 에서 시작해 새 버전마다 1 씩 오른다.
- 영구 삭제 직후 같은 id 의 메타 조회가 한 번 성공으로 돌아왔다가 곧 없는 것으로 바뀌었다. 삭제 결과를 메타 조회로 확인하지 않고 삭제 응답으로 판단한다.
- 웹 드라이브 화면 주소는 프로젝트 드라이브와 개인 드라이브 모두 `/drive/{projectId}/{folderId}` 다. `/drive` 만 열면 `/drive/{개인 프로젝트 id}` 로 간다.

## 요구사항 연결

| ID | 해결 방법 |
| --- | --- |
| REQ1 | 대상 해석기가 프로젝트 코드를 프로젝트 id 로 바꾸고(기존 `resolveProject`), 드라이브 클라이언트의 `getDriveByProject` 로 드라이브 id 를 얻는다. 링크는 `/drive/{projectId}[/{folderId}]` 로 읽는다. `--folder` 가 없으면 `getRootFolder` 로 최상위 폴더 id 를 얻는다 |
| REQ2 | `--private` 면 `getPrivateDrive` 로 개인 드라이브를 얻는다. 개인 드라이브 링크는 프로젝트 드라이브 링크와 모양이 같아 REQ1 과 같은 경로로 풀린다 |
| REQ3 | `listFiles` 가 `page` 를 늘리며 `totalCount` 만큼 모은다. 표·`--json`·`--quiet` 은 새 드라이브 포매터가 낸다 |
| REQ4 | `uploadFile` 전에 목록으로 같은 이름을 확인하고 올린다. 출력은 `post file upload` 와 같은 꼴이다 |
| REQ5 | 같은 이름 판정(아래 「같은 이름 판정」)으로 멈추거나 `uploadNewVersion` 을 부른다. 서버의 같은 이름 거절은 판정과 실행 사이에 끼어든 경쟁으로 보고, 목록을 다시 읽어 겹친 id 를 찾아 같은 안내로 낸다(아래 「오류 변환」) |
| REQ6 | 파일 id 로 드라이브를 찾고(공식 API 는 드라이브 없는 메타, 웹은 지정 필요) `downloadFile` 로 받아 기존 `saveDownload` 로 저장한다. 폴더면 서버가 주는 zip 이름을 쓴다 |
| REQ7 | 같은 이름 판정 뒤 `createFolder` 를 부른다 |
| REQ8 | 파일 메타로 드라이브를 찾고, 목적지 폴더 목록으로 같은 이름을 판정한 뒤 `moveFile` 을 부른다. `--new-version` 이어도 판정하고, 결과가 「파일 하나」 이고 옮기는 대상도 파일일 때만 서버의 합치기를 쓴다. 그 뒤 목적지 목록에서 합쳐진 파일 id 와 버전을 찾아 낸다 |
| REQ9 | 기존 `authorizeDeletion` 으로 확인한다. 순서는 아래 「삭제 순서」 를 따른다. 폴더면 확인 전에 목록 첫 페이지의 `totalCount` 로 바로 아래 항목 수를 얻는다. 기본은 `moveFile(…, "trash")`, `--permanent` 는 메타의 `parentFile` 이 휴지통이 아니면 먼저 휴지통에 보내고 `deleteFile` 을 부른다 |
| REQ10 | 드라이브 영역 계약을 공개 API 구현과 웹 구현이 함께 구현한다. 웹 구현은 응답을 공개 API 모양으로 바꾼다(아래 「웹 응답 변환」). 지원 명령은 `commands/web-support/drive.ts` 에 둔다 |
| REQ11 | 아래 「오류 변환」 을 따른다 |

## 책임과 경계

새 api 영역 `api/drive/` 를 [ADR-082](../../adr/082-code-structure.md) 의 영역 규칙대로 만든다. `types.ts` 가 `DriveClient` 계약과 DTO, `public.ts` 가 공개 API 구현, `web.ts` 가 웹 구현이다.
`DoorayClient` 교집합, 공개 쪽 조립 `src/api/public/index.ts` 의 `createPublicClient`, 웹 쪽 조립 `createWebClient` 에 `drive` 를 더한다.
웹 지원 목록 `commands/web-support/drive.ts` 를 만들고 `src/commands/web-support.ts` 의 영역 이름, 영역별 목록, 전체 목록에 등록한다.

명령은 `commands/drive/` 에 둔다. `index.ts` 가 `dooray drive` 나무를 내보내고, 하위 명령 파일이 하나씩 있다.
대상 해석(프로젝트 코드, `--private`, 링크, `--folder` → 드라이브 id 와 폴더 id)은 읽기 전용이라 `resolvers/drive-target.ts` 가 맡는다. resolver 는 `ProjectClient` 와 `DriveClient` 계약만 받는다.
resolver 는 경고를 직접 쓰지 않고 무시한 입력의 목록을 결과에 담아 돌려주며, 명령이 stderr 로 경고한다.
링크 모양 판정은 `src/utils/dooray-url.ts` 에 `parseDoorayDriveUrl` 로 더한다. 호스트는 같은 파일의 업무·위키 링크와 같은 범위(`*.dooray.com`)를 받는다. 다른 도메인 테넌트는 그 파일의 기존 규칙이 넓어질 때 함께 넓힌다.
같은 이름 판정은 API 를 모르는 순수 함수로 `commands/drive/` 안에 둔다. 판정 규칙이 명령 영역 밖에서 쓰이지 않는다.

쓰기 명령은 캐시를 건드리지 않는다. 드라이브 목록은 캐시하지 않으므로 `services/` 를 거치지 않는다([ADR-042](../../adr/042-cache-invalidation-on-mutation.md) 대상 아님).

## 인터페이스와 데이터

`DriveClient` 계약(이름은 구현에서 다듬을 수 있다):

| 메서드 | 공개 API | 웹 |
| --- | --- | --- |
| `getDriveByProject(projectId)` | `drive/public.ts` 가 `GET /project/v1/projects/{id}` 를 직접 불러 `drive.id` 를 쓴다(`ProjectClient` 에 단건 조회가 없다) | `/v2/wapi/drives/{projectId}` |
| `getPrivateDrive()` | `drives?type=private` | `/v2/wapi/drives` 의 `type: "private"` |
| `getRootFolder(driveId)` | `files?type=folder&subTypes=root` 에서 `subType === "root"` 를 고른다 | 같은 질의 |
| `getFileMeta(fileId, driveId?)` | 드라이브가 없으면 `/drive/v1/files/{id}` 로 `driveId` 를 얻는다. `parentFile` 이 필요한 자리(영구 삭제, 이동)는 드라이브 경로로 다시 조회한다. 재시도를 끈다(아래 「오류 변환」) | 드라이브가 없으면 부르기 전에 막는다 |
| `listFiles(driveId, parentId)` | 페이지를 모아 공개 API 원소 배열 | 같은 원소로 변환 |
| `uploadFile(driveId, parentId, path)` | 307 따라가기 | uploads 경로 |
| `uploadNewVersion(driveId, fileId, path)` | `PUT ?media=raw` 307 | uploads update 경로 |
| `downloadFile(driveId, fileId)` | 307 따라가기. 드라이브 없는 다운로드(`/drive/v1/files/{id}?media=raw`)는 공식 목록에 있지만 문서가 「제공하지 않음」 이라 적어 쓰지 않는다 | downloads 경로 |
| `createFolder(driveId, parentId, name)` | create-folder | 같은 경로 |
| `moveFile(driveId, fileId, destinationId)` | move. `"trash"` 를 받는다 | 같은 경로 |
| `deleteFile(driveId, fileId)` | DELETE | DELETE |

공개 API 의 307 업로드와 다운로드는 `PublicHttp.requestFileServer` 와 `followDownloadRedirect` 를 그대로 쓴다([ADR-074](https://github.com/jon890/dooray-cli/blob/0f9ae7b50c95505b98d15b163c02b14b1632fac2/docs/adr/074-file-redirect-hardening.md)). 업로드 본문은 `uploadBlob` 으로 만들어 MIME 형식을 붙인다(실측에서 형식 없이 올리면 `application/octet-stream` 으로 저장됐다).
웹은 `WebHttp.upload` 와 `requestBytes` 를 쓴다. 두 경로는 테넌트 웹 주소 아래라 기존 출처 검사를 그대로 통과한다.

### 같은 이름 판정

이름을 `normalize("NFC")` 와 `toLocaleLowerCase("und")` 로 맞춘 뒤 같으면 같은 이름이다([스펙 DECISION16](spec.md)).
판정은 대상 폴더의 목록 전체(파일과 폴더)를 본다. 결과는 「없음」, 「파일 하나」, 「폴더」, 「여럿」 넷이다.

| 결과 | 기본 | `--new-version` |
| --- | --- | --- |
| 없음 | 진행 | 진행(새 파일·일반 이동) |
| 파일 하나 | 종료 코드 3, 그 id 와 옵션 안내 | 업로드는 그 파일의 새 버전, 이동은 서버 합치기 |
| 폴더 | 종료 코드 3 | 종료 코드 3 |
| 여럿 | 종료 코드 3, 후보 id | 종료 코드 3, 후보 id |

서버가 이름을 하나로 지키므로 「여럿」 은 실측에서 나오지 않았다. 대소문자 처리처럼 서버와 CLI 의 판정이 어긋날 때를 막는 방어다.

### 웹 응답 변환

웹 응답은 `result.content` 나 `result.{totalCount, contents}` 에 싸여 온다. 공개 API 원소로 바꿀 때:

- 그대로 옮기는 칸: `id`, `driveId`, `name`, `version`, `revision`, `type`, `subType`, `mimeType`, `size`, `hasFolders`, `annotations`, `parentFile`.
- `createdAt`·`updatedAt` 은 웹이 `+09:00` 오프셋으로 주고 공개 API 는 `Z` 로 준다. 같은 시각을 공개 API 표기로 바꾼다.
- `createOrganizationMemberId`·`lastUpdateOrganizationMemberId` 를 `creator.organizationMemberId`·`lastUpdater.organizationMemberId` 로 옮긴다.
- 웹에만 있는 칸(`projectId`, `tenantId`, `me`, `downloadUrl`, `webOfficeUrl`, `lock`, `references` 등)은 버린다.
- 새 버전 응답의 `id` 는 JSON 숫자로 온다. 큰 정수 보존 파서([ADR-051](../../adr/051-json-large-integer-precision.md))는 정밀도를 잃는 값만 문자열로 두므로, 다른 영역처럼 `identifier()`(`src/api/web/convert.ts`)로 늘 문자열로 바꾼다.
- `isSuccessful: false` 는 기존 `WebHttp` 가 오류로 바꾼다. 결과 코드로 나누는 일은 「오류 변환」 이 정한다.

### 대상 지정

| 입력 | 드라이브 | 폴더 |
| --- | --- | --- |
| 링크 `/drive/{projectId}/{folderId}` | `getDriveByProject(projectId)` | `folderId` |
| 링크 `/drive/{projectId}` | 같다 | 최상위 |
| 공유 폴더 화면 링크 `/drive/shared/views/{folderId}?driveId={driveId}&...` | 주소의 `driveId`. 프로젝트를 조회하지 않는다 | `folderId` |
| 공유 폴더 안 링크 `/drive/shared/{projectId}/{folderId}` | `getDriveByProject(projectId)`. 권한 거절이면 공유 폴더 화면 주소를 넘기라고 안내한다 | `folderId` |
| 프로젝트 코드 [`--folder`] | `resolveProject` → `getDriveByProject` | `--folder` 또는 최상위 |
| `--private` [`--folder`] | `getPrivateDrive` | `--folder` 또는 최상위 |
| 파일 id 만(다운로드, 이동, 삭제) | 공개 API: 드라이브 없는 메타의 `driveId`. 웹: 지정 필요(이 문서 DECISION3, 스펙 DECISION27) | 해당 없음 |

링크와 다른 지정이 함께 오면 링크를 쓰고 나머지를 무시하며 경고한다([스펙 DECISION15](spec.md)).

프로젝트 멤버가 아닌 사용자가 폴더만 공유받으면 `getDriveByProject` 가 권한으로 거절된다(2026-12-07 실측). 공유 폴더 화면 주소에는 드라이브 id 가 있어 이 조회를 건너뛴다. 프로젝트 코드나 드라이브 id 없는 링크에서 이 조회가 권한으로 거절되면 대상 해석기가 같은 안내를 붙인다.

### 명령 모양

[스펙 DECISION9](spec.md) 의 이름과 사용자가 본 예시(`dooray drive upload <project> --folder <폴더 id> --file receipt.pdf`, `dooray drive download <project> <파일 id> -o ./files`, `dooray drive move <project> <파일 id> --to <폴더 id>`)를 따른다.
`[대상]` 은 프로젝트 코드, 프로젝트 id, 드라이브 링크 중 하나다. `--private` 는 `[대상]` 자리를 대신한다.

| 명령 | 인자와 옵션 | 일반 출력 | `--json` | `--quiet` |
| --- | --- | --- | --- | --- |
| `list` | `[대상] [--folder <id>] [--private]` | 표(종류, 이름, 크기, 수정 시각, id) | 공개 API 원소 배열 | id 한 줄씩 |
| `upload` | `[대상] [파일 경로] [--file <경로>] [--folder <id>] [--private] [--new-version]` | `post file upload` 와 같은 꼴. 새 버전이면 스펙 DECISION19 | 업로드 응답의 `result` | id |
| `download` | `[대상] <파일 id> [-o <dir>] [--output-file <경로>] [--private]` | 저장한 경로 | 저장 경로와 메타(`{path, file}`) | 저장한 경로 |
| `mkdir` | `[대상] <이름> [--folder <부모 id>] [--private]` | 「폴더 생성 완료: <이름> (ID: <id>)」 | 응답의 `result`(`{id}`) | id |
| `move` | `[대상] <파일 id> --to <폴더 id> [--new-version] [--private]` | 「이동 완료: <이름> → <목적지 이름>」, 합쳤으면 합쳐진 파일 id 와 버전 | `{id, destinationFileId}`, 합쳤으면 합쳐진 파일의 `{id, version}` | 이동 뒤 파일 id |
| `delete` | `[대상] <파일 id> [--permanent] [-y, --yes] [--private]` | 「휴지통으로 옮김: <이름>」 또는 「영구 삭제: <이름>」 | `{id, trashed, permanent}` | id |

- 위치 인자가 하나뿐인 `download`, `move`, `delete` 는 그것을 파일 id 로 읽는다. 둘이면 앞이 `[대상]` 이다. `upload` 도 같은 규칙으로 파일 경로를 읽고, `--file` 이 있으면 위치 인자 하나를 `[대상]` 으로 읽는다. `mkdir` 은 이름이 필수다.
- `list`, `upload`, `mkdir` 에서 `[대상]` 과 `--private` 가 모두 없으면 종료 코드 3 이다.
- 공개 API 의 이동·삭제 응답 `result` 는 `null` 이라 `--json` 은 CLI 가 위처럼 만든다. 서버 응답 모양이 아니라 동작 결과임을 `--help` 에 적는다.

### 다운로드 저장

- 저장 이름은 `post file download` 처럼 `content-disposition` 을 `parseContentDispositionFileName` 으로 읽고, 실패하면 메타의 `name`(폴더면 `<이름>.zip`)으로 `fallbackFileName` 을 쓴다.
- 저장은 기존 `saveDownload` 다. 응답을 메모리에 올린 뒤 쓴다. 폴더 zip 도 같다. 크기 상한은 두지 않고, 기존 첨부 다운로드와 같은 제약으로 받아들인다. 큰 폴더가 문제가 되면 스트리밍 저장을 따로 다룬다.

### 삭제 순서

[ADR-036](https://github.com/jon890/dooray-cli/blob/0f9ae7b50c95505b98d15b163c02b14b1632fac2/docs/adr/036-delete-confirmation-policy.md) 의 「non-TTY 이고 `-y` 가 없으면 식별자 해석을 포함한 API 접근 전에 종료 코드 3」 을 지킨다.

1. `-y` 가 없고 TTY 가 아니면 설정 조회 전에 종료 코드 3.
2. 대상 해석, 메타 조회(이름, 종류, 휴지통 여부), 폴더면 목록 첫 페이지(`size=1`)의 `totalCount`. 공개 API에서 드라이브를 지정하지 않은 영구 삭제는 첫 메타에서 `driveId` 를 찾은 뒤 드라이브를 지정해 메타를 다시 읽는다.
3. `-y` 가 없으면 확인. 문구는 휴지통과 영구를 구분하고 폴더면 「폴더와 그 안의 모든 항목(바로 아래 N개)」 을 보인다. `-y` 면 확인만 건너뛰고 2 는 그대로 한다(영구 삭제의 휴지통 판정에 메타가 필요하다).
4. 기본은 휴지통 이동. `--permanent` 면 메타의 `parentFile.path` 가 `trash` 가 아닐 때 먼저 휴지통에 보내고 영구 삭제한다. 휴지통에 간 폴더의 하위 항목을 직접 가리키면 그 항목의 `parentFile.path` 는 휴지통이 아니므로 휴지통 이동부터 한다.

`drive delete` 는 되돌릴 수 있는 휴지통 이동에도 이 확인을 건다. [ADR-036](https://github.com/jon890/dooray-cli/blob/0f9ae7b50c95505b98d15b163c02b14b1632fac2/docs/adr/036-delete-confirmation-policy.md) 의 적용 범위(되돌릴 수 없는 여섯 명령)를 넓히는 선택이고 이유는 [ADR-086](../../adr/086-drive-files.md) 이 갖는다.

### 오류 변환

2026-12-01 실측한 응답을 아래처럼 바꾼다. 실측하지 못한 칸은 구현 PR 의 실제 계정 실행에서 채운다.

| 경우 | 공개 API 응답 | 웹 응답 | CLI |
| --- | --- | --- | --- |
| 같은 이름 거절(업로드, 폴더 만들기) | 409 `Duplicate request.` (업로드는 307 뒤 파일 서버가 준다) | 200, 결과 코드 `-15100202`(업로드), `-100202`(폴더) | 목록을 다시 읽어 겹친 id 를 찾고 스펙 REQ5 의 안내, 종료 코드 3 |
| 권한 없음 | 200, 결과 코드 `-15700100` `No access authority.`, 403 | 200, 결과 코드 `-700100`, 403 | 종료 코드 2. 서버 문구 뒤에 공유 권한이나 프로젝트 멤버 여부를 확인하라는 안내를 붙인다 |
| 공유받은 폴더에 권한 없는 작업(업로드) | 미실측 | 200, 결과 코드 `-15400204` `No access authority`(2026-12-07) | 권한 없음과 같다 |
| 없는 파일 id 의 메타 | 500 | 200, 결과 코드 `-100201` | 「찾을 수 없음」, 종료 코드 1 |
| 다른 드라이브로 이동 | 200, 결과 코드 `-15100201` | 미실측 | 서버 메시지, 종료 코드 1 |
| 자기 안으로 이동 | 200, 결과 코드 `-15900700` | 미실측 | 서버 메시지, 종료 코드 1 |
| 없는 폴더 id 로 목록·업로드·폴더 만들기·이동 목적지, 없는 파일 id 로 다운로드 | 미실측 | 미실측 | 서버 메시지, 종료 코드 1 |

이 표를 따르려면 공용 HTTP 를 조금 바꾼다. 둘 다 기존 영역의 동작은 그대로 두는 확장이다.

- `PublicHttp`: 드라이브 공개 구현은 쓰기 응답의 `header.isSuccessful` 을 보고 결과 코드를 담은 오류를 던진다(공용 함수로 `public/http.ts` 에 둔다). `requestFileServer` 는 호출자가 받을 상태 코드(409)를 넘기면 예외 대신 응답을 돌려주는 옵션을 받는다. 메타 조회는 ky 의 요청별 `retry: 0` 으로 500 재시도를 끈다(없는 id 가 500 이라 재시도하면 수 초를 기다린다). 진짜 서버 오류와 구분하지 못하므로 문구는 「찾을 수 없거나 서버 오류」 로 쓴다.
- `WebHttp`: `throwBodyFailure` 가 던지는 오류에 서버의 `resultCode` 를 담는다(`DoorayCliError` 를 넓힌 하위 클래스). 영역 `web.ts` 가 코드로 나눈다.

### 산출물

구현 PR 이 함께 바꾸는 문서다. [ADR-081](../../adr/081-web-session-auth.md) 의 웹 경로 기록 규칙에 따라 웹 경로 명세는 그 PR 에서 쓴다.

- `docs/api/web-endpoints/drive.md` 와 색인 `docs/api/web-endpoints.md`: 이 문서 「실측 요약」 의 웹 칸을 메서드마다 옮긴다.
- `docs/guide/` 의 드라이브 안내, `skills/dooray-cli/references/drive.md` 와 `SKILL.md` 명령 목록, `docs/prd.md` 의 MVP 범위(그 절은 없어졌고 지금은 "제품 범위와 성공 기준" 이다), `README.md` 의 「할 수 있는 일」 표.

## 실패와 일관성

- 같은 이름 판정과 업로드·폴더 만들기·이동 사이에 다른 사람이 같은 이름을 만들 수 있다. 업로드와 폴더 만들기는 서버가 거절하므로 같은 안내로 바꾼다. 이동은 서버가 합치므로 판정 직후의 짧은 틈에서 합쳐질 수 있다. 이 틈은 받아들인다(서버에 조건부 이동이 없다).
- `--permanent` 의 휴지통 이동 뒤 영구 삭제가 실패하면 「휴지통으로 옮겼고 영구 삭제는 실패했다」 와 서버 메시지를 내고 「오류 변환」 의 종료 코드(권한 없음이면 2, 그 밖은 1)로 끝난다([스펙 DECISION21](spec.md)). 휴지통 이동은 되돌리지 않는다.
- 업로드 도중 실패는 서버가 파일을 만들지 않는다. CLI 가 지울 것이 없다.
- 공개 API 는 성공처럼 HTTP 200 을 주면서 `isSuccessful: false` 를 주는 경로(영구 삭제, 이동)가 있다. 드라이브 공개 구현은 모든 쓰기 응답의 `header.isSuccessful` 을 확인한다.
- 옮기는 대상이 폴더면 목적지에 같은 이름(파일이든 폴더든)이 있을 때 옵션과 무관하게 멈춘다. 폴더의 합치기는 실측하지 않았고, 폴더를 새 버전으로 만들 수 없다.

## 검증 전략

- 단위 테스트: 같은 이름 판정(대소문자, NFD, 폴더, 여럿), 링크 해석, 대상 지정 조합과 무시 경고, 웹 응답 변환(픽스처는 이번 실측 응답에서 id 와 이름을 가상 값으로 바꿔 만든다), 공개 구현의 307 과 `isSuccessful: false` 처리, 삭제 확인 문구(파일, 폴더, 영구).
- 명령 테스트: 기존 `post file` 명령 테스트처럼 클라이언트를 mock 해 출력 모드와 종료 코드를 본다. 웹 지원 목록 테스트에 drive 를 더한다.
- 실제 계정 실행: 구현 PR 마다 확인용 폴더에서 API 키 방식과 웹 방식으로 해당 명령을 한 번씩 돌린다. 「오류 변환」 의 미실측 칸도 채운다.
- 웹 쿠키 확인: 구현 PR1 의 첫 작업으로 SESSION 쿠키 하나만 붙인 Node 요청이 드라이브 읽기와 업로드에 통하는지 본다. 추가 헤더(CSRF 등)가 필요하면 공용 `WebHttp` 를 고치기 전에 그 명령을 웹 지원 목록에서 빼고 ask 로 알린다.

## 결정

| ID | 결정 | 답 | 누가 | 근거 |
| --- | --- | --- | --- | --- |
| DECISION1 | 같은 이름 판정을 어디서 하나 | CLI 가 올리기·만들기·옮기기 전에 목록으로 판정하고, 서버의 거절도 같은 안내로 바꾼다 | 작성자 | 이동은 서버가 거절하지 않고 합친다. 업로드·폴더는 서버가 거절하지만 메시지(`Duplicate request.`)로는 기존 파일 id 를 알 수 없다 |
| DECISION2 | 드라이브 id 를 얻는 방법 | 프로젝트 id 로 공개 API 는 프로젝트 조회, 웹은 `/v2/wapi/drives/{projectId}` | 작성자 | 개인 드라이브도 프로젝트 id 를 가져 한 경로로 풀린다. `drives?projectId=` 는 실측에서 무시됐다 |
| DECISION3 | 웹 방식에서 드라이브 지정 없는 파일 id | 드라이브 지정을 요구한다. 없으면 API 를 부르기 전에 종료 코드 3 으로 안내한다. API 키 방식은 파일 id 만으로 된다 | 사용자 2026-12-01 | 웹 경로에 파일 id 만으로 드라이브를 찾는 경로가 없고, 드라이브를 차례로 조회하면 호출 수가 드라이브 수만큼 는다([스펙 DECISION27](spec.md)) |
| DECISION4 | 새 api 영역 | `api/drive/` 와 `commands/drive/` | 작성자 | [ADR-082](../../adr/082-code-structure.md) 의 영역 규칙 |
| DECISION5 | 웹 경로 사용 근거 | [ADR-081](../../adr/081-web-session-auth.md) 의 웹 방식 범위 안이다. 공식 문서에 없는 쓰기 경로지만 세션 인증 경로라 [ADR-062](https://github.com/jon890/dooray-cli/blob/0f9ae7b50c95505b98d15b163c02b14b1632fac2/docs/adr/062-undocumented-endpoint-policy.md) 의 API 키 정책이 아니라 [ADR-081](../../adr/081-web-session-auth.md) 의 예외를 따른다 | 작성자 | 스펙 DECISION8 |
