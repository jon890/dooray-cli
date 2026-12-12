# 드라이브 파일 전송과 정리

프로젝트나 개인 드라이브에서 파일을 올리고 내려받을 수 있어요. 폴더를 만들고 파일이나 폴더를 옮기거나 삭제할 수도 있어요.

## 폴더 지정하기

```bash
dooray drive list <project> --folder <folder-id>
dooray drive list --private --folder <folder-id>
dooray drive list '<drive-url>'
```

프로젝트 코드나 `--private` 로 지정하면 `--folder` 를 생략할 때 최상위 폴더를 열어요. 브라우저 주소창에서 복사한 드라이브 링크를 주면 그 링크에 담긴 폴더를 열고 `--folder`, `--private` 는 경고와 함께 무시해요. 목록은 모든 페이지를 이어서 읽어요.

다른 프로젝트의 폴더를 공유받았다면 그 프로젝트의 멤버가 아니어도 돼요. 웹의 공유 폴더 목록에서 폴더를 연 화면 주소(`/drive/shared/views/<folder-id>?...&driveId=...`)를 그대로 넘기면 주소에 담긴 드라이브와 폴더를 써요. 폴더 안으로 들어간 주소(`/drive/shared/<project-id>/<folder-id>`)에는 드라이브 정보가 없어서 프로젝트로 드라이브를 찾아요. 프로젝트 멤버가 아니면 권한 오류가 나는데, 그때는 공유 폴더 목록의 화면 주소를 넘겨 주세요.

권한 때문에 서버가 거절하면 종료 코드 2로 끝나고 이유를 알려 줘요. 공유받은 권한에 업로드가 없으면 공유 폴더 주소를 줘도 올릴 수 없어요.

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

## 폴더 만들기와 이동

```bash
dooray drive mkdir --private '영수증' --folder <parent-id>
dooray drive move <project> <file-id> --to <folder-id>
```

폴더를 만들 때 같은 이름의 파일이나 폴더가 있으면 그 ID를 알려 주고 멈춰요. 이동은 같은 드라이브 안에서만 할 수 있어요. 목적지에 같은 이름의 파일이 있다면 `--new-version` 을 붙여 그 파일의 새 버전으로 합칠 수 있어요. 같은 이름의 폴더가 있거나 옮기는 항목이 폴더라면 합칠 수 없어요.

## 휴지통과 영구 삭제

```bash
dooray drive delete --private <file-id>
dooray drive delete --private <folder-id> --permanent
```

기본 동작은 휴지통 이동이에요. `--permanent` 를 주면 휴지통으로 보낸 뒤 영구 삭제해요. 폴더를 지우면 안의 항목도 함께 지워져요. 확인 메시지에서 폴더 바로 아래의 항목 수를 볼 수 있어요. 자동화에서 확인을 생략하려면 `-y` 또는 `--yes` 를 지정하세요. 휴지통 이동까지 됐지만 영구 삭제에 실패하면 명령이 휴지통 상태와 실패 이유를 알려 줘요.

API 키 방식에서는 이동·삭제도 파일 또는 폴더 ID만으로 대상을 가리킬 수 있어요. 웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 `--private` 도 지정하세요.

## 사람에게 파일 공유하기

```bash
dooray drive share add <project> <file-id> --viewer 홍길동 --editor user@example.com
dooray drive share list <project> <file-id>
dooray drive share remove <project> <file-id> --member 홍길동
```

다른 드라이브 명령처럼 프로젝트 코드나 드라이브 링크를 먼저, 파일 ID 를 뒤에 써요. 개인 드라이브면 파일 ID 하나에 `--private` 를 붙여요.
사람은 조직 전체에서 이름이나 이메일로 찾아요. 이름이 여러 사람에게 맞으면 후보를 보여 주고 아무것도 바꾸지 않으니, 이메일로 다시 지정하세요.
이미 다른 권한으로 공유한 사람을 다시 넣으면 그 권한으로 옮겨요. 같은 명령을 다시 실행해도 공유 상태는 그대로예요.
`--editor` 는 웹 오피스로 여는 문서면 편집 권한, 그 밖의 파일이면 이름 바꾸기 권한이에요.

공식 API 에 사람별 공유가 없어서 이 명령은 웹 경로와 저장된 SESSION 쿠키를 써요. API 키 방식에서도 쿠키를 저장해 두면 돼요([설정 안내](setup.md#api-키-방식에서-웹-전용-명령-쓰기)).

자동화에서 쓰는 출력 형식은 [드라이브 명령 참조](../../skills/dooray-cli/references/drive.md)에 있어요.

## 공유 링크 만들기

```bash
dooray drive link create <file-id>
dooray drive link create <project> <file-id> --scope guest --expire 2026-12-31
dooray drive link list <file-id>
dooray drive link delete <file-id> <link-id>
```

링크를 아는 사람이 파일을 받을 수 있는 주소를 만들어요. 기본은 손님을 뺀 조직 멤버만 받을 수 있고, 7일 뒤 만료돼요.
`--scope` 는 `member`(손님 제외 조직 멤버), `guest`(손님 포함), `external`(외부 포함) 중에서 골라요. `external` 은 링크를 아는 누구나 받을 수 있어요.
`--expire` 는 `30d` 같은 일 단위 기간이나 `YYYY-MM-DD` 날짜예요. 날짜면 그날 23:59:59 에 만료돼요.
링크는 프로젝트 관리자와 파일 생성자만 만들 수 있어요. 목록은 프로젝트 관리자가 아니면 내가 만든 링크만 보여요. 만료된 링크는 `--expired` 로 봐요.
지운 링크는 되살릴 수 없어서 삭제 전에 확인을 물어요. 스크립트에서는 `-y` 를 붙여요.
API 키 방식은 파일 ID 만으로 되고, 웹 방식은 프로젝트 코드, 드라이브 링크, `--private` 중 하나가 필요해요.
