# comment

## 댓글 추가

```bash
dooray post comment add <project> <number> --body "댓글 내용"
dooray post comment add <project> <number> --body-file ./comment.md
```

본문이 비었거나 공백뿐이면 등록하지 않고 종료 코드 3 으로 끝난다. `--json` 은 `{"id": "<comment-id>"}` 를, `--quiet` 은 댓글 id 만 낸다.

## 목록 필터

옵션 목록은 `dooray post comment list --help` 를 본다. 기본 정렬은 오래된 것이 먼저이고, `--latest <n>` 은 `--sort desc` 와 `--size n` 을 합친 단축이며 최대 100 이다.

```bash
dooray post comment list <project> <number> --latest 5
dooray post comment list <project> <number> --since 2026-04-27
dooray post comment list <project> <number> --from-author 홍길동
```

table 출력은 Creator 컬럼을 프로젝트 멤버 캐시로 채운다. `--json` 은 raw 응답을 유지한다.

## 댓글 주소로 지정하기

`get`, `edit`, `delete`, `react` 와 `comment file` 명령은 업무 주소 끝의
`#comment-<commentId>` 에서 댓글 ID를 읽는다. 댓글 주소를 첫 인자로 주거나 `--url`에 넣으면 된다.

```bash
dooray post comment get "https://example.dooray.com/project/tasks/<postId>#comment-<commentId>" --json
dooray post comment file download --url "https://example.dooray.com/project/tasks/<postId>#comment-<commentId>" --file-id <fileId>
```

댓글 ID를 `--comment-id`나 위치 인자로 함께 주면 주소의 댓글 ID와 같아야 한다. 다르면 종료 코드 3으로 멈춘다.
댓글 주소를 첫 인자로 줬다면 바로 뒤에 댓글 ID를 줄 수 있고, 주소를 `--url`에 넣었다면 첫 위치 인자에 댓글 ID를 줄 수 있다.
댓글 주소로 첨부 파일을 지정할 때는 업로드에 `--file`, 내려받기와 삭제에 `--file-id`를 쓴다.
위치 인자로 파일을 지정하려면 주소와 같은 댓글 ID를 먼저 준 뒤 파일을 준다.
댓글이나 파일을 삭제할 때는 터미널의 확인을 거치며, 비대화형 실행에서는 `-y`가 필요하다.

## 단일 댓글 본문 가져오기

`post comment get <project> <number> <comment-id> --json` 으로 본문과 댓글 조회 API가 노출한 파일을 `attachments`로 받는다.
웹 UI에서 직접 첨부한 파일은 누락될 수 있다.
`comment list` 를 받아 jq 로 필터링할 필요가 없다.

상세 파일 조작 규칙과 대체 확인 경로는 [post.md](post.md)를 따른다.

본문을 고칠 때는 이 순서로 한다.

1. `dooray post comment get <p> <n> <id> --json | jq -r '.body.content' > current.md`
2. 파일을 편집한다
3. `dooray post comment edit <p> <n> <id> --body-file current.md --no-confirm`

주는 본문의 형식이 기존과 다르면 3번에 `--mime-type` 을 함께 준다. 값은 `text/x-markdown` 과 `text/html` 이다.

3번의 `--no-confirm` 은 첨부 보호 확인을 건너뛴다. 본문에서 기존 첨부 markdown 을 지우지 않았을 때만 쓴다.

## 댓글 첨부와 본문 형식

댓글 본문의 형식에 따라 두 명령이 멈추는 조건이 있다.

- `post comment file upload` 는 댓글 본문이 `text/html` 이면 파일을 올리기 전에 종료 코드 3 으로 멈춘다.
  그 형식의 첨부 표기가 확인되지 않아, 올려도 본문에서 그 파일에 닿을 수 없다
- `post comment file delete` 는 본문에서 그 파일의 참조를 찾지 못하면
  본문도 파일도 건드리지 않고 종료 코드 3 으로 멈춘다.
  파일만 지우려면 `dooray post file delete <project> <number> <file-id>` 를 쓴다

`post comment edit` 의 `--mention` 과 `--mention-group` 과 `--link-task` 도
본문이 `text/html` 이면 같은 종료 코드로 멈춘다. 표기는 [mention-link.md](mention-link.md) 를 읽는다.
