# 드라이브 파일 올리고 받기

프로젝트 또는 개인 드라이브에서 폴더의 파일 목록을 보고, 파일을 올리고, 파일이나 폴더를 내려받을 수 있어요.

## 폴더 지정하기

```bash
dooray drive list <project> --folder <folder-id>
dooray drive list --private --folder <folder-id>
dooray drive list '<drive-url>'
```

프로젝트 코드나 `--private` 로 지정하면 `--folder` 를 생략할 때 최상위 폴더를 열어요. 브라우저 주소창에서 복사한 드라이브 링크를 주면 그 링크에 담긴 폴더를 열고 `--folder`, `--private` 는 경고와 함께 무시해요. 목록은 모든 페이지를 이어서 읽어요.

## 파일 올리기

```bash
dooray drive upload <project> --folder <folder-id> --file receipt.pdf
dooray drive upload '<drive-url>' receipt.pdf
```

같은 이름의 파일이 이미 있으면 기존 파일 ID를 알려 주고 멈춰요. 그 파일의 새 버전으로 올릴 때는 같은 명령에 `--new-version` 을 붙여요. 대소문자나 한글 조합 방식만 다른 이름도 같은 이름으로 봐요. 같은 이름의 폴더나 후보가 여럿이면 새 버전 옵션을 줘도 멈춰요.

## 파일과 폴더 내려받기

```bash
dooray drive download <file-id> --output-file ./files/receipt.pdf
dooray drive download <project> <folder-id> -o ./files
dooray drive download --private <file-id>
```

API 키를 쓰면 파일 ID만으로 내려받을 수 있어요. 웹 로그인 방식에서는 프로젝트 코드, 드라이브 링크 또는 `--private` 도 필요해요. 폴더 ID를 주면 ZIP으로 내려받아요.

`-o` 는 이미 있는 디렉터리에 원래 이름으로 저장해요. 기본값은 현재 디렉터리예요. 파일 이름까지 지정하려면 `--output-file` 을 써요.

자동화에서 쓰는 출력 형식은 [드라이브 명령 참조](../../skills/dooray-cli/references/drive.md)에 있어요.
