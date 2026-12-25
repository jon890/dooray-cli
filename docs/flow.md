# 주요 흐름

여러 명령이 함께 지나는 흐름만 둔다. 명령 하나의 옵션과 동작은 `dooray <명령> --help`, [가이드](#상세-설계), `skills/dooray-cli/references/`, 코드와 그 주석이 갖는다. 폴더와 계층의 책임은 [구조 문서](code-architecture.md)가 갖는다.

## 주요 상호작용

### 명령 실행

`dooray` API 를 부르는 명령이 지나는 길이다.

```mermaid
---
config:
  look: handDrawn
---
flowchart TD
    A["명령 입력"] --> B["웹 방식 지원 검사<br/>(src/index.ts 의 preAction)"]
    B --> C["입력 검사와 설정 읽기"]
    C --> D{"인증 방식"}
    D -->|api-key| E["공개 API 클라이언트"]
    D -->|web| F["웹 클라이언트"]
    E & F --> G["이름, 번호, URL 을<br/>식별자로 해석<br/>(캐시를 함께 쓴다)"]
    G --> H["API 호출"]
    H --> I["표, JSON, quiet 출력<br/>데이터는 stdout<br/>진행과 경고는 stderr"]
    B & C & G & H -->|오류| X["전역 catch<br/>오류 메시지와 종료 코드"]

    classDef step fill:#e7f0ff,stroke:#3b6fb6,color:#102a43
    classDef branch fill:#fff4d6,stroke:#b7791f,color:#3d2c02
    classDef remote fill:#e6f6e6,stroke:#2f855a,color:#123524
    classDef failure fill:#fde8e8,stroke:#c53030,color:#4a1010
    class A,B,C,G,I step
    class D branch
    class E,F,H remote
    class X failure
```

- 클라이언트는 `createClient` 가 인증 방식에 따라 고른다. 두 구현은 같은 `DoorayClient` 계약을 따른다 (`src/api/dooray-client.ts`).
- 웹 방식이 지원하지 않는 명령과 옵션은 API 를 부르기 전에 막는다. 웹 전용 명령은 인증 방식이 `api-key` 여도 저장한 세션 쿠키로 웹 클라이언트를 만든다 (`src/commands/web-support.ts`, [ADR-081](adr/081-web-session-auth.md)).
- `setup`, `config`, `doctor`, `cache`, `skill`, `feedback` 과 `mail` 계열은 이 검사에서 빠진다. `mail` 은 Dooray HTTP API 대신 IMAP, SMTP 를 쓴다.
- 오류는 `src/index.ts` 의 전역 catch 한 곳에서 접두사와 종료 코드를 붙인다.
- 일부 항목만 실패했거나 호출 상한에 걸린 명령은 결과를 낸 뒤 0 이 아닌 종료 코드를 남긴다.

### 이름 해석과 캐시

```mermaid
---
config:
  look: handDrawn
---
flowchart TD
    A["해석할 이름이나 번호"] --> B{"캐시 파일이 있고<br/>TTL 이내"}
    B -->|예| C["캐시에서 찾는다"]
    B -->|아니오| D["API 목록 조회"]
    D --> E["~/.dooray/cache/ 에 저장"]
    E --> C

    W["설정의 계정·환경 변경<br/>태그 생성과 그룹 변경"] --> S["services 가<br/>저장 뒤 캐시 삭제"]
    X["cache clear, cache refresh"] --> Y["캐시 전체 삭제"]

    classDef step fill:#e7f0ff,stroke:#3b6fb6,color:#102a43
    classDef branch fill:#fff4d6,stroke:#b7791f,color:#3d2c02
    classDef remote fill:#e6f6e6,stroke:#2f855a,color:#123524
    classDef write fill:#fde8e8,stroke:#c53030,color:#4a1010
    class A,C,E step
    class B branch
    class D remote
    class W,X,S,Y write
```

- 프로젝트나 멤버 자리에 15자리 이상 숫자를 주면 식별자로 보고 이름 해석을 건너뛴다 ([ADR-030](adr/030-resolveproject-numeric-fallback.md)).
- 무엇이 어느 캐시를 지우는지는 [ADR-042](adr/042-cache-invalidation-on-mutation.md) 와 `src/services/` 가 갖는다. TTL 은 `src/cache/types.ts` 가 갖는다.
- `cache clear` 와 `cache refresh` 는 API 를 부르지 않는다. 다음 조회가 다시 채운다.

### `$EDITOR` 로 쓰고 고치기

`post edit`, `wiki page edit`, 업무 댓글과 위키 댓글의 `add`, `edit`, 메신저 전송 명령은 본문을 옵션으로 주지 않으면 편집기를 연다.

```mermaid
---
config:
  look: handDrawn
---
flowchart TD
    A["명령 입력"] --> B{"편집기 대신 쓸<br/>옵션이 있는가"}
    B -->|예| E["옵션 값으로 요청을 만든다"]
    B -->|아니오| C["임시 파일을 만들고<br/>$EDITOR 실행"]
    C --> D{"보낼 내용이 있는가"}
    D -->|아니오| N["API 를 부르지 않고 끝낸다"]
    D -->|예| E
    E --> F["API 쓰기 호출"]

    classDef step fill:#e7f0ff,stroke:#3b6fb6,color:#102a43
    classDef branch fill:#fff4d6,stroke:#b7791f,color:#3d2c02
    classDef remote fill:#e6f6e6,stroke:#2f855a,color:#123524
    class A,C,E,N step
    class B,D branch
    class F remote
```

- `$EDITOR` 가 없거나 편집기가 0 이 아닌 코드로 끝나면 종료 코드 3이다 (`src/editor/index.ts`).
- "보낼 내용이 없다" 의 뜻과 종료 코드는 명령마다 다르다. 바뀌지 않았으면 그냥 끝내는 명령도 있고, 빈 본문을 종료 코드 3으로 거부하는 명령도 있다 ([ADR-068](adr/068-comment-add-rejects-empty-body.md)).
- 어떤 옵션이 편집기를 건너뛰는지는 [본문 형식](../skills/dooray-cli/SKILL.md)과 각 명령 파일이 갖는다.
- `create` 계열은 편집기를 열지 않는다.
- `post edit`, `post replace`, `wiki page replace`, `post comment edit` 은 기존 첨부 참조가 사라지면 쓰기 전에 확인한다 (`src/body/attachment-check.ts`). `wiki page edit` 은 확인하지 않는다.

### 삭제 전 확인

```mermaid
---
config:
  look: handDrawn
---
flowchart TD
    A["삭제 명령 입력"] --> B{"-y, --yes"}
    B -->|있음| G["대상 해석과 삭제 호출"]
    B -->|없음| C{"TTY"}
    C -->|아니오| X["설정과 API 를 읽기 전에<br/>종료 코드 3"]
    C -->|예| D["확인 질문, 기본값 아니오"]
    D -->|거절| E["취소하고 성공 종료"]
    D -->|승인| G

    classDef step fill:#e7f0ff,stroke:#3b6fb6,color:#102a43
    classDef branch fill:#fff4d6,stroke:#b7791f,color:#3d2c02
    classDef remote fill:#e6f6e6,stroke:#2f855a,color:#123524
    classDef failure fill:#fde8e8,stroke:#c53030,color:#4a1010
    class A,D,E step
    class B,C branch
    class G remote
    class X failure
```

- 삭제 명령은 `src/utils/delete-confirmation.ts` 의 같은 함수를 쓴다. 정책은 [ADR-036](adr/036-delete-confirmation-policy.md) 이 갖는다.
- 확인 문구에 대상 이름이나 시각을 보이는 명령은 TTY 확인 단계 안에서 대상을 먼저 조회한다.
- 메일 답장 발송 전 확인은 삭제와 다른 규약이다 ([ADR-060](adr/060-mail-reply-confirmation-policy.md)).

## 상세 설계

명령별 사용법과 동작은 가이드에 있다.

- [설치와 설정](guide/setup.md)
- [업무와 위키](guide/post-wiki.md)
- [캘린더](guide/calendar.md)
- [드라이브](guide/drive.md)
- [메신저](guide/messenger.md)
- [Dooray 문체 페르소나](guide/persona.md)

여러 파일에 걸친 설계는 기능 폴더에 있다.

- [웹 로그인 세션 인증](features/web-session-auth/design.md)
- [코드 구조 정리](features/code-structure/design.md)
- [비밀값과 캐시 파일 보호](features/secret-file-hardening/design.md)
- [드라이브 파일 명령](features/drive-files/design.md)
- [드라이브 파일 공유](features/drive-share/design.md)
- [메신저 파일 보내기와 대화방 웹 주소](features/messenger-file-send/design.md)
- [스트림 변경 기록 보기](features/stream-change-records/design.md)
- [스트림 메일 색인 조회](features/stream-mail-index/design.md)

## 공통 상태와 실패 처리

| 계약 | 원본 |
| --- | --- |
| 종료 코드 | `src/utils/exit-codes.ts` |
| 호출 한도와 429 재시도 | [ADR-039](adr/039-rate-limit-token-bucket.md) |
| 대량 조회의 호출 상한 | [ADR-087](adr/087-bulk-read-commands.md) |
| 첨부 파일의 307 redirect | [ADR-015](adr/015-file-attachment-307-redirect.md), [ADR-074](adr/074-file-redirect-hardening.md) |
| `--json` 출력의 모양 | [CLAUDE.md](../CLAUDE.md) 의 명령 공통 규약 |

<!-- 문서 양식: flow -->
