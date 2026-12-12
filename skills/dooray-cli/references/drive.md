# 드라이브 파일 명령

| 명령 | 입력 | `--json` | `--quiet` |
| --- | --- | --- | --- |
| `dooray drive list` | `[대상] [--private] [--folder <id>]` | 공개 API 원소 배열 | 항목 ID 한 줄씩 |
| `dooray drive upload` | `[대상] [파일 경로] [--file <경로>] [--private] [--folder <id>] [--new-version]` | 공개 API의 업로드 결과. 새 버전이면 `{id, version}` | 파일 ID |
| `dooray drive download` | `[대상] <파일·폴더 id> [--private] [-o <디렉터리>] [--output-file <경로>]` | `{path, file}`. `file` 은 메타 응답 | 저장 경로 |
| `dooray drive mkdir` | `[대상] <이름> [--private] [--folder <상위 폴더 ID>]` | `{id}` | 폴더 ID |
| `dooray drive move` | `[대상] <파일·폴더 ID> --to <목적지 폴더 ID> [--private] [--new-version]` | `{id, destinationFileId}`. 합치면 `{id, version}` | 이동 뒤 파일·폴더 ID |
| `dooray drive delete` | `[대상] <파일·폴더 ID> [--private] [--permanent] [-y, --yes]` | `{id, trashed, permanent}` | 파일·폴더 ID |
| `dooray drive share add` | `<파일 ID> [대상] [--private] --editor <사람>... --viewer <사람>...` | 저장 뒤 웹 응답 `{to, cc}` | 바뀐 멤버 ID |
| `dooray drive share remove` | `<파일 ID> [대상] [--private] --member <사람>...` | 저장 뒤 웹 응답 `{to, cc}` | 바뀐 멤버 ID |
| `dooray drive share list` | `<파일 ID> [대상] [--private]` | 웹 응답 `{to, cc}` 그대로. `to` 가 편집, `cc` 가 보기 | 멤버 ID 한 줄씩 |
| `dooray drive link create` | `[대상] <파일 ID> [--private] [--scope member\|guest\|external] [--expire <Nd\|YYYY-MM-DD>]` | 만든 링크의 공개 API 단건 조회 모양 | 링크 주소 |
| `dooray drive link list` | `[대상] <파일 ID> [--private] [--expired]` | 공개 API 링크 배열 | 링크 ID 한 줄씩 |
| `dooray drive link delete` | `[대상] <파일 ID> <링크 ID> [--private] [-y]` | `{id, deleted}` | 링크 ID |

- 대상은 프로젝트 코드나 웹 드라이브 링크다. 개인 드라이브는 `--private` 로 지정한다. 목록, 업로드, 폴더 생성에서 폴더를 지정하지 않으면 최상위를 쓴다. 링크와 `--folder`, `--private` 를 함께 주면 링크를 쓴다는 경고가 나온다.
- 링크는 `/drive/<projectId>[/<folderId>]` 와 공유받은 폴더 주소를 받는다. 공유 폴더 목록에서 연 화면 주소(`/drive/shared/views/<folderId>?...&driveId=<driveId>`)는 주소의 드라이브를 그대로 써서 프로젝트 멤버가 아니어도 된다. 폴더 안 주소(`/drive/shared/<projectId>/<folderId>`)는 프로젝트로 드라이브를 찾으므로 멤버가 아니면 권한 오류가 나고, 화면 주소를 넘기라고 안내한다.
- 다운로드·이동·삭제는 API 키 방식에서 파일·폴더 ID만으로 동작한다. 웹 방식은 드라이브를 함께 지정한다.
- 폴더 생성은 같은 이름의 항목이 있으면 종료 코드 3으로 멈춘다. 이동에서 `--new-version` 을 지정하면 같은 이름의 파일에 합쳐진다. 합치는 양쪽 모두 파일이어야 한다.
- 삭제는 확인 후 휴지통으로 보낸다. `--permanent` 를 지정하면 영구 삭제까지 한다. non-TTY에서는 `-y` 또는 `--yes` 가 없으면 요청 전에 종료 코드 3으로 중단한다.
- 업로드는 파일 경로를 마지막 위치 인자나 `--file` 로 받는다. 같은 이름의 파일이 있으면 종료 코드 3과 그 ID를 낸다. 기존 파일을 갱신하려면 `--new-version` 을 명시한다. 같은 이름이 없으면 새 파일이 생긴다. 이름이 같은 폴더나 여러 후보가 있으면 쓰지 않는다.
- 다운로드에서 위치 인자가 하나면 파일·폴더 ID다. 웹 방식은 대상이나 `--private` 가 필요하다. 폴더는 ZIP으로 저장한다. 다른 이름에 저장할 때는 `--output-file` 을 쓴다.
- 권한이 없으면 종료 코드 2, 대상이 없으면 종료 코드 1이다. 권한 거절에는 공유 권한에 그 작업(업로드 등)이 없거나 프로젝트 멤버가 아닐 수 있다는 안내가 붙는다.

## 사람별 공유

- `drive share` 는 공식 API 가 없어 웹 경로와 저장된 SESSION 쿠키를 쓴다. `auth-mode` 가 `api-key` 여도 같고, 쿠키가 없거나 만료되면 종료 코드 3 과 `dooray config set session-cookie -` 안내가 나온다.
- 파일 ID 가 먼저, 대상(프로젝트 코드나 드라이브 링크)이 뒤다. 다른 드라이브 명령과 순서가 반대다. 대상도 `--private` 도 없으면 요청 전에 종료 코드 3이다.
- 사람은 조직 전체에서 찾는다. `@` 가 있으면 이메일 정확일치, 15자리 이상 숫자는 멤버 ID, 그 밖은 이름이다. 이름은 정확일치 한 명을 먼저 고르고, 없으면 부분일치 한 명을 고른다. 여럿이면 후보의 이름과 이메일을 보이고 종료 코드 3으로 멈춘다. 조직에 없는 이메일은 공유할 수 없다.
- 한 사람이라도 못 찾거나 공유 권한이 없으면(종료 코드 2) 아무것도 저장하지 않는다. 폴더 ID 는 종료 코드 3이다.
- add 에서 다른 권한으로 이미 공유된 사람은 그 권한으로 옮긴다. 같은 권한이면 저장하지 않고 stderr 에 `이미 공유됨` 을 내고 성공한다. 이미 드라이브 멤버인 사람은 넣고 stderr 로 알린다. remove 는 확인을 묻지 않고, 공유되지 않은 사람은 stderr 에 `공유되지 않음` 을 내고 성공한다.
- 바뀐 사람은 stdout 에 한 줄씩(`보기 공유: …`, `보기에서 편집(으)로: …`, `공유 해제(보기): …`) 나온다.
- `--editor` 는 웹 오피스 문서면 편집, 그 밖의 파일이면 이름 바꾸기 권한이다.
- `list` 표 머리는 `전체 N명(편집 a, 보기 b)` 이다. 이름을 찾지 못한 대상은 ID 만 보인다. 공유 권한이 없어도 볼 수 있는 파일이면 조회된다.

## 공유 링크

- `drive link` 는 API 키 방식이면 공식 API, 웹 방식이면 웹 경로를 쓴다. `--json` 은 두 방식 모두 공개 API 모양(`id`, `sharedLink`, `scope`, `createdAt`, `expiredAt`, `creator`)이고 시각은 UTC 다.
- 대상은 다른 드라이브 명령처럼 앞에 두고 생략할 수 있다. API 키 방식은 파일 ID 만으로 되고, 웹 방식은 대상이나 `--private` 가 없으면 종료 코드 3이다.
- `create` 기본값은 범위 `member`(손님 제외 조직 멤버), 만료 7일이다. `--scope guest` 는 `memberAndGuest`, `external` 은 `memberAndGuestAndExternal` 로 보낸다. `--expire` 는 `7d` 같은 일 단위 기간이나 `YYYY-MM-DD`(그날 로컬 23:59:59)다. 0 이하 기간, 지난 날짜, 모르는 범위는 요청 전에 종료 코드 3이다. 오늘 날짜는 받는다.
- 링크는 프로젝트 관리자와 파일 생성자만 만들고 지울 수 있다. 권한이 없으면 종료 코드 2다.
- `list` 는 유효한 링크만 보이고 `--expired` 면 만료된 링크만 보인다. 프로젝트 관리자가 아니면 자기가 만든 링크만 나온다. 링크가 없으면 stdout 안내와 종료 코드 0이다.
- `delete` 는 확인을 묻고 `-y` 로 생략한다. non-TTY 에서 `-y` 가 없으면 설정을 읽기 전에 종료 코드 3이다.
