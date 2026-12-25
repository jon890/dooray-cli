# 기여하기

이슈와 PR 모두 환영한다.

## 개발 환경

```bash
git clone https://github.com/jon890/dooray-cli.git
cd dooray-cli
pnpm install

pnpm run build       # tsup 으로 dist/index.js 단일 번들 생성
pnpm test            # vitest
pnpm tsc --noEmit    # 타입 검사 (빌드는 타입을 검사하지 않는다)

node dist/index.js --help   # 빌드 결과 직접 실행
npm link                    # dooray 명령으로 실행
```

`pnpm` 을 쓴다. 빌드는 `tsup`(esbuild) 이 담당하고 `tsc` 는 타입 검사 전용이므로,
타입 오류를 잡으려면 `pnpm tsc --noEmit` 를 따로 돌려야 한다.

## 새 명령을 추가할 때

1. `src/api/<영역>/types.ts` 의 영역 인터페이스에 메서드를 더하고 `src/api/<영역>/public.ts` 에 구현한다. 기존 메서드로 되는지 먼저 확인한다
2. 웹 방식(`auth-mode web`)이 지원할 명령이면 `src/api/<영역>/web.ts` 에도 구현하고, 영역 계약 전체를 구현한 객체를 돌려준다. 지원하지 않을 명령은 `src/commands/web-support/<영역>.ts` 의 지원 목록에 넣지 않는다. 지원하면 그 목록에 명령과 막을 옵션을 적고 `docs/api/web-endpoints/` 에 실측을 남긴다
3. 이름을 ID 로 바꿔야 하면 `src/resolvers/` 에 resolver 를 만든다. 매칭 정책은 정확일치 → 부분일치 → 모호하면 후보와 함께 에러다
4. `src/commands/` 에 명령을 정의한다. 인접한 명령의 구조를 따르는 것이 가장 빠르다
5. 출력은 `src/formatters/` 에서 표·JSON·quiet 세 모드를 모두 지원한다
6. `src/**/*.test.ts` 에 테스트를 추가한다

새 설정 값이 필요하면 `src/config/` 의 스키마와 `config set` 처리에 키를 추가한다.

Dooray API 의 동작이 문서와 다르거나 직관에 반하면 그 코드의 머리 주석이나 [docs/api/](docs/api/) 에 확인한 날짜, 값과 함께 적는다.
파일 업로드의 307 리다이렉트나 multipart 필드 순서처럼, 모르고 접근하면 다시 막히는 것들이 있다.

## PR 을 낼 때

- 커밋과 PR 제목은 `type(scope): 설명` 형식을 쓴다
- 커밋 메시지와 PR 본문은 한국어로 쓴다
- 커밋 작성자 메일은 GitHub noreply 주소나 개인 공개 메일을 쓰고, 이름에 팀이나 회사를 붙이지 않는다. CI 가 PR 의 커밋을 검사하며, 걸리면 고치는 방법을 로그에 출력한다
- PR 을 열면 CI 가 빌드와 테스트를 돌리고, Claude 가 코드 리뷰를 남긴다
- 리뷰는 P1 부터 P5 까지 등급을 붙인다. P1 이 남으면 머지하지 않고, P2 는 고치거나 PR 에 까닭을 적는다

## 버그와 제안

CLI 안에서 바로 이슈를 만들 수 있다.

```bash
dooray feedback                                   # 대화형
dooray feedback --title "제목" --body "내용" --label bug
dooray feedback --last --title "에러 제목"        # 직전 실패 명령을 자동 첨부
```

`--last` 는 미리 켜야 한다: `dooray config set track-last-run true`.
argv 는 API 키 같은 값을 가린 뒤 저장한다. `config set <키> <값>` 의 값도 키와 관계없이 가린다.
`--last` 는 `--title` 을 줘도 등록 전에 본문 미리보기를 stderr 로 보여 주고 확인을 받는다.
터미널이 아닌 환경에서는 미리보기를 확인한 뒤 `--yes` 를 붙여 다시 실행해야 등록된다.

[GitHub Issues](https://github.com/jon890/dooray-cli/issues) 에 직접 올려도 된다.

## 프로젝트 구조

폴더 배치, 새 파일의 자리, 의존 방향, 이름 규칙은 [docs/code-architecture.md](docs/code-architecture.md)가 소유한다.
쓰는 라이브러리와 Node 버전은 [package.json](package.json)에 있다.

| 문서 | 담는 것 |
| --- | --- |
| [docs/prd.md](docs/prd.md) | 제품의 목적과 대상, 주요 시나리오, 범위와 성공 기준 |
| [docs/flow.md](docs/flow.md) | 여러 기능이 함께 지나는 큰 흐름과 상세 설계 링크 |
| [docs/code-architecture.md](docs/code-architecture.md) | 폴더 배치, 새 파일의 자리, 의존 방향, 이름 규칙 |
| [docs/data-schema.md](docs/data-schema.md) | 저장 형식을 정의한 코드의 목차와 형식을 바꿀 때의 규칙 |
| [docs/adr/INDEX.md](docs/adr/INDEX.md) | 기술이나 구조를 고른 기록 |

이 저장소를 AI 에이전트로 만든 과정은
[AI 에이전트와 함께 MVP 만들기](https://blog.fosworld.co.kr/posts/AI/practice/mvp-with-ai-agent.md) 에 있다.
