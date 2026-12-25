# wiki

## 페이지 ID 만 알 때

**project 를 찾을 필요가 없다.** `--id` 하나로 조회한다.

```
dooray wiki page get --id <page-id>
```

`wiki page get`, `wiki page edit`, `wiki page replace`, `wiki page delete`, `wiki page move`, `wiki page file`, `wiki page comment` 가 `--id` 만으로 동작한다.
`wiki page create` 는 `--id` 를 받지 않고 `<project>` 가 필수다.

`--project` 는 선택이다. 함께 주면 wikiId 를 해석하는 호출을 한 번 아낀다.
반복 실행하는 자동화라면 함께 주는 편이 빠르다.

위키를 이름으로 찾아야 하는 경우는 다음 절에서 다룬다.

## 위키를 이름으로 찾는다

페이지 ID 를 모르고 위키 자체를 찾아야 할 때, 또는 그 위키의 페이지 목록이나 트리를 보려 할 때 쓴다.

```
dooray wiki list --search <위키 이름 일부>   # Project 열의 값이 다음 명령의 project 인자다
dooray wiki pages <project>
dooray wiki tree <project>
```

- `--search` 는 이름을 대소문자 무시 부분 일치로 찾는다. 이름의 대소문자를 가정하지 않아도 된다.
- `--search` 는 전체 목록에서 찾으므로 `--page` 와 `--size` 를 무시한다.
- `--json` 은 서버 응답을 그대로 내므로 project 코드가 없다.
  자동화는 `project.id` 를 그대로 project 자리에 넣을 수 있다.

## 위키 본문 링크의 앞 숫자는 project 가 아니다

위키 본문의 페이지 링크는 `dooray://<orgId>/pages/<pageId>` 형태다.
앞 숫자는 orgId 이고 project 도 위키 ID 도 아니다.
그 값을 project 자리에 넣으면 `프로젝트에 위키가 없습니다` 로 끝난다.

pageId 는 뒤 숫자다. 그것만 떼어 `--id` 에 넣으면 된다.

브라우저 주소창의 `https://<tenant>.dooray.com/wiki/<wikiId>/<pageId>` 형태는 `--url` 로 그대로 넣을 수 있다.

## 페이지 계층 훑기

`wiki tree --json` 은 flat 배열이고 `wiki pages --json` 과 같은 스키마다.
`parentPageId` 로 계층을 조립하므로 두 명령의 파싱 코드를 공유할 수 있다.
`wiki pages` 는 root 만 주고, 전체 계층이 필요하면 `wiki tree` 를 쓴다.

```bash
dooray wiki tree <project> --json
dooray wiki tree <project> --depth 2        # 깊이 상한
```

## 인라인 이미지는 본문에 자동 삽입되지 않는다

`--type inline_image` 로 올려도 본문은 바뀌지 않는다.
`--json` 의 `markdownSnippet` 을 받아 본문에 직접 넣어야 화면에 보인다.

```bash
SNIPPET=$(dooray wiki page file upload <project> <page-id> \
  --file ./diagram.png --type inline_image --json | jq -r '.markdownSnippet')
# → "![diagram.png](/wikis/<wikiId>/files/<attachFileId>)"

CURRENT_BODY=$(dooray wiki page get <project> <page-id> --json | jq -r '.body.content')
dooray wiki page edit <project> <page-id> --body "${CURRENT_BODY}

${SNIPPET}"
```

기존 본문을 먼저 받아 뒤에 이어 붙인다. `--body` 는 전체 교체이므로 snippet 만 넣으면 본문이 사라진다.
`wiki page edit` 은 기존 본문 형식을 그대로 유지하므로, 주는 본문의 형식이 기존과 다르면 `--mime-type` 을 함께 준다.

## 본문 전체 수정과 댓글 수정의 확인

`wiki page edit` 과 `wiki page comment edit` 은 새 본문이 비었거나 공백뿐이면 저장하지 않고 종료 코드 3 으로 끝난다.
편집기에서 바꾸지 않고 닫으면 변경 없음으로 끝난다.

`wiki page edit` 은 새 본문에서 기존 첨부나 인라인 이미지 참조(`/wikis/.../files/<id>`)가 빠지면 확인을 받고, TTY 가 아니면 종료 코드 3 으로 중단한다.
의도한 것이면 `--no-confirm` 을 붙인다.
이 확인을 위해 `--body` 나 `--body-file` 을 주면 `--mime-type` 이 있어도 기존 페이지를 한 번 조회한다.

`wiki page comment edit` 도 새 본문에서 기존 파일이나 이미지 표시(`/wikis/.../files/<id>`, `dooray://<orgId>/files/<id>`, `/files/<id>`)가 빠지면 같은 확인을 받는다.
댓글의 첨부 목록은 조회하지 않고 기존 본문의 표시만 비교한다. 의도한 것이면 `--no-confirm` 을 붙인다.

## 본문 일부만 치환

긴 페이지에서 몇 군데만 고칠 때는 `wiki page edit --body` 대신 `wiki page replace` 를 쓴다.
`--body` 는 전체 교체라 전문을 받아 고쳐 다시 보내야 한다.

```bash
dooray wiki page replace --id <page-id> --old "v1.2" --new "v1.3" --dry-run
dooray wiki page replace --id <page-id> --old-file old.md --new-file new.md
dooray wiki page replace --id <page-id> --old "TODO" --new "완료" --all
```

정확 일치, 유일성, `--all`, `--dry-run`, stdin 규칙은 `post replace` 와 같다 — [post.md](post.md#본문-일부만-치환).
다른 점은 다음과 같다.

- 대상은 `wiki page edit` 과 같게 `--id <page-id>`, `<project> <page-id>`, `--url` 로 준다
- 본문만 바꾸고 제목은 건드리지 않는다. 본문 형식은 기존 값을 유지한다
- 치환으로 첨부나 인라인 이미지 참조(`/wikis/.../files/<id>`)가 사라지면 확인을 받는다. 의도한 것이면 `--no-confirm`
- 성공하면 `--json` 은 `{ wikiId, pageId, replaced }`, `--quiet` 은 pageId 다

## 첨부 일괄 내려받기

```bash
dooray wiki page file download <project> <page-id> <file-id> --output-file <path>   # 저장 파일 경로 지정, -o 는 무시
dooray wiki page file download-all <project> <page-id> -o <dir>
dooray wiki page file list <project> <page-id>   # type 컬럼으로 general 과 inline_image 구분
```

`list` 는 general 첨부와 inline 이미지를 합쳐 보여준다.

## 페이지 삭제

삭제 확인은 [SKILL.md](../SKILL.md) 의 「삭제 명령의 확인 동작」 을 따른다.

빈 제목·본문으로 덮는 soft delete 우회는 쓰지 않는다. 페이지가 트리에 남아 혼란을 준다.

하위 페이지가 있는 페이지를 지우면 하위는 삭제한 페이지의 부모 아래로 재부착된다. orphan 은 생기지 않는다.

## 위키 페이지 이동 사용법

페이지를 옮길 때는 새 부모 페이지를 `--parent` 로 반드시 지정한다.

```bash
dooray wiki page move <project> <page-id> --parent <parent-page-id>
```

하위 페이지는 기본으로 함께 이동한다.
페이지 하나만 옮기려면 `--no-children` 을 붙인다.

```bash
dooray wiki page move --id <page-id> --parent <parent-page-id> --no-children
```

형제 사이 정렬은 `--first` 또는 `--before <page-id>` 로 바꾼다.
다른 위키로 옮길 때는 `--to-wiki <project-or-wiki-id>` 를 붙인다.
값에는 프로젝트 코드나 위키 ID 를 줄 수 있다.
대상 위키에 권한이 없으면 명령은 오류로 끝난다.

이동 명령에는 삭제 명령과 달리 실행 전 확인 절차가 없다.

페이지를 지우고 다시 만드는 방식은 쓰지 않는다.
첨부와 인라인 이미지, 댓글, 페이지 ID 가 사라진다.

`wiki page edit` 은 부모를 바꾸지 못한다.
수정 요청에 부모 필드를 넣어도 해당 필드는 무시된다.
