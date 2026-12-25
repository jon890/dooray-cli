# dooray-cli 코드 구조

`src/` 는 계층 폴더로 나누고, `api/` 안만 영역별로 다시 나눈다 ([ADR-082](adr/082-code-structure.md)).

## 디렉터리 배치

| 폴더 | 넣는 것 | 넣지 않는 것 |
| --- | --- | --- |
| `src/api/` | HTTP, IMAP, SMTP 래퍼와 API 요청, 응답 타입 | 이름을 식별자로 바꾸는 일, 출력 서식 |
| `src/api/<영역>/` | 그 영역의 계약, DTO, 공개 구현, 웹 구현 | 다른 영역의 구현 |
| `src/api/common/` | 여러 영역이 함께 쓰는 응답 구조와 DTO | 한 영역만 쓰는 DTO |
| `src/api/public/` | 공개 API 구현의 공용 부분(HTTP, 영역 구현 조립) | 영역별 구현 |
| `src/api/web/` | 웹 구현의 공용 부분(HTTP, 영역 구현 조립, 변환 도구, 고정 응답) | 영역별 구현 |
| `src/api/mail/` | IMAP, SMTP 처리. `DoorayClient` 계약 밖이다 | Dooray HTTP API 호출 |
| `src/resolvers/` | 사람이 준 이름, URL, 부분 입력을 식별자로 바꾸는 코드 | 쓰기 |
| `src/services/` | 캐시의 유효성을 깨는 변경 | 이름을 식별자로 바꾸는 일 |
| `src/cache/` | `~/.dooray/cache/` 의 파일 CRUD 와 TTL | API 호출 |
| `src/config/` | `~/.dooray/config.json` 의 CRUD 와 비밀값 저장소 | 캐시 처리 |
| `src/skill/` | 번들 스킬의 설치 상태 판정과 install, update | 명령 출력 |
| `src/editor/` | `$EDITOR` 실행과 frontmatter 직렬화 | API 호출 |
| `src/formatters/` | 엔티티별 표, JSON, quiet 출력 | API 호출 |
| `src/body/` | 본문 입력, 마크업, 참조와 첨부 확인 규칙 | API, 캐시 타입에 기대는 코드 |
| `src/utils/` | 오류, 종료 코드, 표준 입력, 출력 정리 같은 공통 부품 | 영역을 아는 코드 |
| `src/commands/` | 명령 정의. 아래 계층을 조합한다 | 다른 계층이 가져다 쓰는 코드 |
| `src/commands/<영역>/` | 그 영역의 명령 나무, 명령 파일, 명령 파일에서 뺀 그 영역의 로직 | 다른 영역과 함께 쓰는 코드 |
| `src/commands/web-support/` | 웹 방식이 지원하는 명령, 옵션의 영역별 목록 ([ADR-081](adr/081-web-session-auth.md)) | 명령 구현 |
| `scripts/` | `node:` 빌트인만 쓰는 검사, 도구 스크립트와 그 테스트 ([ADR-048](adr/048-checks-to-mjs.md)) | npm 의존성이 필요한 스크립트 |

`src/` 바로 아래에는 진입점 `index.ts`, 버전 `version.ts`, 소스 전체를 보는 테스트만 둔다.

`dooray skill` 명령의 관리형 설치는 `skills/dooray-cli` 에만 적용한다. `skills/dooray-persona` 는 설치 대상에도 npm 패키지에도 넣지 않고 저장소를 내려받아 스킬 폴더를 직접 연결해 쓴다. 설치기가 스킬 하나를 전제로 `SKILL.md` 와 `references/` 만 복사해서, 실행 스크립트가 본체인 이 스킬은 설치해도 동작하지 않는다. 또 이 워크플로는 CLI 사용자 모두에게 필요하지 않고 설치를 되돌리는 명령이 없어, 설치 기본값에 넣지 않는다.

## 새 파일을 둘 자리

### 명령과 로직

1. 명령 파일과, 명령 파일에서 뺀 그 영역의 로직은 `src/commands/<영역>/` 에 둔다.
   영역의 `index.ts` 가 명령 나무를 내보내고, `src/index.ts` 는 그것을 붙이기만 한다.
2. 두 명령 영역이 함께 쓰는 코드는 하는 일에 맞는 아래 계층(`resolvers`, `services`, `formatters`, `body`, `utils` 등)에 둔다. 명령 영역끼리는 서로 가져오지 않기 때문이다.
3. 이름을 식별자로 바꾸는 코드는 `src/resolvers/` 에 둔다. 읽기 전용이라 쓰기 함수를 넣지 않는다.
4. 캐시의 유효성을 깨는 변경은 `src/services/` 를 거친다. 그 함수가 성공 직후 무효해진 캐시를 지운다 ([ADR-042](adr/042-cache-invalidation-on-mutation.md)).
5. `resolvers` 와 `services` 를 조합하는 일은 `commands` 가 맡는다.

새 명령을 더하는 순서는 [CONTRIBUTING.md](../CONTRIBUTING.md) 의 "새 명령을 추가할 때" 를 본다.

### API

1. 영역의 계약과 DTO, 파라미터는 `src/api/<영역>/types.ts`, 공개 구현은 `public.ts`, 웹 구현은 `web.ts` 에 둔다.
2. 공통 응답 구조와 여러 영역이 쓰는 본문, 참여자, 식별자 DTO 는 `src/api/common/types.ts` 에 둔다.
3. 영역 인터페이스의 메서드를 엮는 조합 함수는 인터페이스에 넣지 않고 `src/api/<영역>/` 에 따로 둔다. 두 구현이 같은 순회를 따로 갖지 않게 하려는 것이다.
4. 웹 응답의 공통 변환은 `src/api/web/convert.ts`, 고정 응답은 `src/api/web/fixtures/<영역>/` 에 둔다.

새 endpoint 를 쓰기 전에 `CLAUDE.md` 의 "API 스펙 확인 절차" 를 따른다.
공식 문서에 없는 경로를 쓰는 조건도 그 절이 소유한다.

### 테스트

테스트는 대상 파일 옆에 둔다.
`pnpm test` 는 `src/` 의 `*.test.ts` 와 `scripts/`, `skills/dooray-persona/scripts/`, `.claude/skills/release/scripts/` 의 `*.test.mjs` 를 돈다.

설정, 캐시 저장소(`src/config/store.ts`, `src/cache/store.ts`)를 주입 없이 직접 부르는 모듈의 테스트는 그 저장소 모듈을 `vi.mock` 으로 덮는다.
**덮지 않으면 `pnpm test` 가 사용자의 실제 `~/.dooray/` 를 바꾼다.**

같은 계열의 테스트를 선례로 삼을 때는 대상 모듈이 의존을 인자로 받는지, 직접 부르는지부터 확인한다.

## 의존 방향

`src/architecture.test.ts` 가 아래 규칙으로 `src/` 의 import 를 검사하고, 어기면 `pnpm test` 가 실패한다.
이 표가 규칙의 원본이고 테스트의 `LAYER_DEPENDENCIES` 가 같은 내용이다. 규칙을 바꾸면 둘을 함께 고친다.

계층은 `src/` 바로 아래 폴더다. `index.ts` 는 entry, `version.ts` 는 version 이다. 같은 계층 안은 언제나 가져와도 된다.

| 가져오는 계층 | 가져와도 되는 계층 |
| --- | --- |
| `version`, `utils` | 없음 |
| `body` | utils |
| `config` | utils |
| `cache` | utils, config |
| `api` | utils, body, config, version |
| `skill` | utils, version |
| `editor` | utils, body, api, cache |
| `formatters` | utils, body, api |
| `resolvers` | utils, body, config, cache, api |
| `services` | utils, body, config, cache, api |
| `commands` | entry 를 뺀 모든 계층 |
| `entry` | 모든 계층 |

### 계층 안의 규칙

- 명령 영역(`commands/<영역>/` 과 `commands/<이름>.ts`)은 다른 명령 영역을 가져오지 않는다. 공용 웹 지원 정책은 `commands/web-support.ts` 에서 가져온다.
- 공개 API 구현(`api/client.ts`, `api/public/`, `api/<영역>/public*.ts`)과 웹 구현(`api/web/`, `api/<영역>/web*.ts`)은 서로 가져오지 않는다. 둘을 고르는 `api/dooray-client.ts` 는 어느 쪽도 아니다.
- `api/<영역>/` 은 다른 영역의 `types.ts` 만 가져온다.
- `api/<영역>/` 은 `api/types.ts`, `api/client.ts` 를 가져오지 않는다. DTO 와 파라미터는 자기 영역이나 다른 영역의 `types.ts`, 공통 응답 구조는 `api/common/types.ts` 에서 가져온다.
- `api/common/` 은 다른 api 영역을 가져오지 않는다. 여러 영역이 쓰는 본문, 참여자, 식별자 DTO 도 이곳에 둔다.
- `resolvers`, `services` 는 `api/dooray-client.ts` 를 가져오지 않는다. 필요한 영역 인터페이스(`api/<영역>/types.ts`)만 받는다.

명령은 `api/dooray-client.ts` 의 `createClient` 로 구현을 받는다.
웹 전용 명령은 `commands/web-support.ts` 의 `runWebOnlyCommand` 를 거쳐 저장된 SESSION 으로 받는다 ([ADR-081](adr/081-web-session-auth.md)).

### 검사 방식

- 테스트 파일(`*.test.ts`)은 검사하지 않는다. mock 을 위해 계층을 넘나든다.
- `import type` 도 센다. 타입만의 의존도 계층을 묶는다.
- 테스트의 `ALLOWED_VIOLATIONS` 는 비어 있고 비어 있어야 한다(테스트가 확인한다). 새 위반은 목록에 더하지 않고 고친다. 목록에 둔 위반이 고쳐졌는데 남아 있어도 테스트가 실패한다.

## 이름 규칙

| 대상 | 규칙 |
| --- | --- |
| 테스트 | `src/` 는 `*.test.ts`, 그 밖은 `*.test.mjs` 다. |
| 구현을 여러 파일로 나눌 때 | 공개 구현은 `public-<주제>.ts`, 웹 구현은 `web-<주제>.ts` 로 짓는다. 의존 검사가 이 이름으로 두 구현을 가린다. |
| 영역 구현 함수 | `create<영역>Public(http)`, `create<영역>Web(context)` 다. 클래스 인스턴스가 아니라 객체 리터럴을 돌려준다. |
| 경로 별칭 | `src/` 아래 파일은 `@/…` 로 가져올 수 있다. `@/utils/errors.js` 는 `src/utils/errors.ts` 다. 별칭 표의 원본은 `tsconfig.json` 의 `paths` 다. |
| 새 파일과 옮긴 파일의 import | 별칭을 쓰고, 같은 폴더의 파일은 `./x.js` 로 둔다. 손대지 않는 기존 import 를 한꺼번에 바꾸지 않는다 ([ADR-082](adr/082-code-structure.md)). |

다음 파일은 이름과 자리를 바꾸지 않는다. 기존 import 경로를 지키는 재내보내기라 구현을 더하지 않으며, `src/architecture.test.ts` 가 그것을 검사한다.

- `src/api/client.ts`
- `src/api/types.ts`
- `src/config/store.ts`
- `src/skill/manager.ts`

<!-- 문서 양식: code-architecture -->
