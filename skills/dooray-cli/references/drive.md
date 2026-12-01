# 드라이브 파일 명령

| 명령 | 입력 | `--json` | `--quiet` |
| --- | --- | --- | --- |
| `dooray drive list` | `[대상] [--private] [--folder <id>]` | 공개 API 원소 배열 | 항목 ID 한 줄씩 |
| `dooray drive upload` | `[대상] [파일 경로] [--file <경로>] [--private] [--folder <id>] [--new-version]` | 공개 API의 업로드 결과. 새 버전이면 `{id, version}` | 파일 ID |
| `dooray drive download` | `[대상] <파일·폴더 id> [--private] [-o <디렉터리>] [--output-file <경로>]` | `{path, file}`. `file` 은 메타 응답 | 저장 경로 |

- 대상은 프로젝트 코드나 웹 드라이브 링크다. 개인 드라이브는 `--private` 로 지정한다. 목록과 업로드에서 폴더를 지정하지 않으면 최상위를 쓴다. 링크와 `--folder`, `--private` 를 함께 주면 링크를 쓴다는 경고가 나온다.
- 업로드는 파일 경로를 마지막 위치 인자나 `--file` 로 받는다. 같은 이름의 파일이 있으면 종료 코드 3과 그 ID를 낸다. 기존 파일을 갱신하려면 `--new-version` 을 명시한다. 같은 이름이 없으면 새 파일이 생긴다. 이름이 같은 폴더나 여러 후보가 있으면 쓰지 않는다.
- 다운로드에서 위치 인자가 하나면 파일·폴더 ID다. 웹 방식은 대상이나 `--private` 가 필요하다. 폴더는 ZIP으로 저장한다. 다른 이름에 저장할 때는 `--output-file` 을 쓴다.
- 권한이 없으면 종료 코드 2, 대상이 없으면 종료 코드 1이다.
