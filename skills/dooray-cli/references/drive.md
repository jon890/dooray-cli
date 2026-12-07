# 드라이브 파일 명령

| 명령 | 입력 | `--json` | `--quiet` |
| --- | --- | --- | --- |
| `dooray drive list` | `[대상] [--private] [--folder <id>]` | 공개 API 원소 배열 | 항목 ID 한 줄씩 |
| `dooray drive upload` | `[대상] [파일 경로] [--file <경로>] [--private] [--folder <id>] [--new-version]` | 공개 API의 업로드 결과. 새 버전이면 `{id, version}` | 파일 ID |
| `dooray drive download` | `[대상] <파일·폴더 id> [--private] [-o <디렉터리>] [--output-file <경로>]` | `{path, file}`. `file` 은 메타 응답 | 저장 경로 |
| `dooray drive mkdir` | `[대상] <이름> [--private] [--folder <상위 폴더 ID>]` | `{id}` | 폴더 ID |
| `dooray drive move` | `[대상] <파일·폴더 ID> --to <목적지 폴더 ID> [--private] [--new-version]` | `{id, destinationFileId}`. 합치면 `{id, version}` | 이동 뒤 파일·폴더 ID |
| `dooray drive delete` | `[대상] <파일·폴더 ID> [--private] [--permanent] [-y, --yes]` | `{id, trashed, permanent}` | 파일·폴더 ID |

- 대상은 프로젝트 코드나 웹 드라이브 링크다. 개인 드라이브는 `--private` 로 지정한다. 목록, 업로드, 폴더 생성에서 폴더를 지정하지 않으면 최상위를 쓴다. 링크와 `--folder`, `--private` 를 함께 주면 링크를 쓴다는 경고가 나온다.
- 링크는 `/drive/<projectId>[/<folderId>]` 와 공유받은 폴더 주소를 받는다. 공유 폴더 목록에서 연 화면 주소(`/drive/shared/views/<folderId>?...&driveId=<driveId>`)는 주소의 드라이브를 그대로 써서 프로젝트 멤버가 아니어도 된다. 폴더 안 주소(`/drive/shared/<projectId>/<folderId>`)는 프로젝트로 드라이브를 찾으므로 멤버가 아니면 권한 오류가 나고, 화면 주소를 넘기라고 안내한다.
- 다운로드·이동·삭제는 API 키 방식에서 파일·폴더 ID만으로 동작한다. 웹 방식은 드라이브를 함께 지정한다.
- 폴더 생성은 같은 이름의 항목이 있으면 종료 코드 3으로 멈춘다. 이동에서 `--new-version` 을 지정하면 같은 이름의 파일에 합쳐진다. 합치는 양쪽 모두 파일이어야 한다.
- 삭제는 확인 후 휴지통으로 보낸다. `--permanent` 를 지정하면 영구 삭제까지 한다. non-TTY에서는 `-y` 또는 `--yes` 가 없으면 요청 전에 종료 코드 3으로 중단한다.
- 업로드는 파일 경로를 마지막 위치 인자나 `--file` 로 받는다. 같은 이름의 파일이 있으면 종료 코드 3과 그 ID를 낸다. 기존 파일을 갱신하려면 `--new-version` 을 명시한다. 같은 이름이 없으면 새 파일이 생긴다. 이름이 같은 폴더나 여러 후보가 있으면 쓰지 않는다.
- 다운로드에서 위치 인자가 하나면 파일·폴더 ID다. 웹 방식은 대상이나 `--private` 가 필요하다. 폴더는 ZIP으로 저장한다. 다른 이름에 저장할 때는 `--output-file` 을 쓴다.
- 권한이 없으면 종료 코드 2, 대상이 없으면 종료 코드 1이다. 권한 거절에는 공유 권한에 그 작업(업로드 등)이 없거나 프로젝트 멤버가 아닐 수 있다는 안내가 붙는다.
