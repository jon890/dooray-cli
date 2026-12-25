# dooray-cli 명령 동작 흐름

이 문서는 명령 입력이 검증, 분기, API 호출을 거쳐 출력으로 바뀌는 경로를 정리한다. 명령 문법과 옵션은 docs/guide/, 에이전트의 명령 선택 기준은 skills/dooray-cli/SKILL.md, 결정 근거와 기각한 대안은 docs/adr/에서 다룬다.

## 최초 설정: `dooray setup`

### `setup`

```mermaid
flowchart TD
    A["setup 시작"] --> B["기존 설정 읽기"]
    B --> AM{"인증 방식"}
    AM -->|API 키| C["테넌트·API 주소 입력"]
    AM -->|웹 로그인 세션| C2["테넌트·API 주소 입력<br/>비공식 경로 경고"]
    C --> C3["API 키 입력"]
    C3 --> D["GET project/v1/projects"]
    D -->|성공| E["GET common/v1/members/me"]
    D -->|실패| C3
    C2 --> C4["SESSION 쿠키 입력"]
    C4 --> W["웹 경로로 내 정보 조회"]
    W -->|실패| C4
    E --> F{"메일 사용"}
    W -->|성공| F
    F -->|예| G["메일 인증정보 입력"]
    F -->|아니오| H{"스킬 설치"}
    G --> H
    H -->|예| I["공용 스킬 설치 흐름"]
    H -->|아니오| T["직전 실행 기록 사용 여부 묻기"]
    I --> T
    T --> J["전체 설정 저장"]
    J --> K["필요하면 캐시 삭제"]
    K --> L["완료 출력"]
```

- 인증 방식은 API 키와 웹 로그인 세션 중 고른다. 웹 방식은 비공식 웹 경로를 쓴다는 경고를 먼저 내고, API 키 대신 브라우저의 `SESSION` 쿠키를 받는다. 웹 방식의 쿠키 규칙과 지원 범위는 [설정 가이드](guide/setup.md)와 [ADR-081](adr/081-web-session-auth.md)이 소유한다.
- API 연결(웹 방식은 내 정보 조회)이 실패하면 설정을 저장하지 않고 API 키(웹 방식은 쿠키) 입력부터 다시 받는다. 테넌트 주소를 만들 수 없을 때는 테넌트명도 다시 받는다.
- 입력 중 `Ctrl+C`가 들어오면 설정 파일을 쓰지 않고 끝난다.
- `~/.claude`, `~/.codex`, `~/.agents`가 모두 없거나 `npx`로 실행한 경우에는 스킬 설치 질문을 건너뛴다. 하나라도 있으면 Claude Code·Codex 공용 설치를 제안한다. 스킬 설치가 실패해도 경고만 내고 설정은 저장한다.
- 마지막 질문은 `feedback --last` 가 쓸 직전 실행 기록(`trackLastRun`)을 켤지다. 기본은 끔이다 ([ADR-023](adr/023-feedback-last-run-tracking.md)).
- 저장 뒤 캐시를 지울지는 [data-schema](data-schema.md)의 「캐시 전체가 무효해지는 조건」을 따른다. 기존 설정이 없으면 지우지 않고, 기존 설정을 읽을 수 없으면 저장 후 지운다. 삭제 실패는 경고로 남긴다.

### `config set`

```mermaid
flowchart TD
    A["키와 값 입력"] --> B{"값이 - 인가"}
    B -->|예| C["표준 입력 읽기"]
    B -->|아니오| D["인자 값 사용"]
    C & D --> E["키와 빈 값 검증"]
    E --> F["기존 설정 읽기"]
    F --> G["설정 저장"]
    G --> H{"캐시 전체 무효 조건"}
    H -->|예| I["전체 캐시 삭제"]
    H -->|아니오| J["완료 출력"]
    I --> J
```

- 지원하지 않는 키나 공백을 제거한 뒤 빈 값이면 종료 코드 3으로 끝난다.
- 기존 설정 파일이 손상됐거나 읽히지 않으면 덮어쓰지 않고 끝난다.
- 캐시를 지우는 조건은 [data-schema](data-schema.md)가 소유한다. API 키·API 주소·인증 방식·세션 쿠키가 실제로 바뀔 때(웹 방식은 테넌트명도)만 지운다. 캐시 삭제가 실패해도 경고만 내고 설정 변경은 성공으로 끝낸다.

## Claude Code·Codex 스킬 관리 흐름

### `skill status`

```mermaid
flowchart TD
    A["설치 대상 검사"] --> B{"대상 종류"}
    B -->|없음| C["missing 판정"]
    B -->|끊긴 링크| D["broken 판정"]
    B -->|관리 밖 항목| E["unmanaged 판정"]
    B -->|관리형 링크| F["매니페스트와 해시 검사"]
    F --> G["current·outdated·modified·corrupt 판정"]
    C & D & E & G --> H{"출력 형식"}
    H --> I["설명·JSON·상태 토큰 출력"]
```

- 상태 조회 자체가 끝나면 설치 상태와 관계없이 종료 코드 0을 반환한다.
- 관리형 콘텐츠의 실제 해시가 매니페스트와 다르면 `modified`, 매니페스트가 없거나 형식·경로가 맞지 않으면 `corrupt`다.
- 절대 경로인 `XDG_DATA_HOME`이 있으면 그 아래 `dooray-cli`, 아니면 `~/.local/share/dooray-cli`를 관리 저장소로 쓴다.
- Claude Code의 `~/.claude/skills/dooray-cli`와 Codex의 `~/.agents/skills/dooray-cli`를 각각 검사하고 에이전트별 상세 상태를 출력한다.
- 전체 상태는 `corrupt`, `modified`, `unmanaged`, `broken`, `outdated`, `missing`, `current` 순으로 먼저 해당하는 상태다. 둘 다 최신일 때만 `current`이며, `--quiet`는 이 토큰 하나를 출력한다.

### `skill install`과 `skill update`

```mermaid
flowchart TD
    A["현재 상태 검사"] --> B{"current 인가"}
    B -->|예| C["변경 없이 출력"]
    B -->|아니오| D{"보호 대상인가"}
    D -->|예, force 없음| E["종료 코드 3"]
    D -->|아니오| F["버전·해시 저장소 준비"]
    D -->|예, force 있음| F
    F --> G["임시 링크 생성"]
    G --> H["기존 대상 백업"]
    H --> I["활성 링크 교체"]
    I -->|실패| J["백업 복구 후 오류"]
    I -->|성공| K["설치 상태 재검사"]
    K --> L["결과 출력"]
```

- `unmanaged`, `modified`, `corrupt`는 `--force`가 없으면 보존하고 종료 코드 3으로 끝난다.
- 양쪽 상태를 먼저 검사하고 같은 관리 저장소로 연결한다. 한쪽에 보호할 항목이 있으면 다른 쪽을 변경하기 전에 실패한다.
- Claude Code만 최신인 기존 설치도 Codex 경로가 없으면 추가 설치한다.
- 같은 버전·해시 저장소가 수정됐거나 손상됐으면 `--force`에서 먼저 별도 백업으로 격리한다.
- 링크 전환이나 사후 검증이 실패하면 가능한 범위에서 양쪽 기존 링크·사용자 항목과 격리한 저장소를 복구한다.
- `doctor` 가 양쪽 설치 상태를 진단하는 방법과 `--json` 의 `checks` 항목, 종료 코드는 [설치와 설정 가이드](guide/setup.md)가 소유한다. 스킬 상태는 종료 코드에 영향을 주지 않는다.

## 일반 조회 흐름

### `project list`

```mermaid
flowchart TD
    A["유형과 검색어 입력"] --> B["설정 검증"]
    B --> C{"프로젝트 캐시 유효"}
    C -->|예| D["캐시 읽기"]
    C -->|아니오| E["GET project/v1/projects"]
    E --> F{"다음 페이지 존재"}
    F -->|예| E
    F -->|아니오| G["캐시 저장"]
    D & G --> H["검색어로 필터"]
    H --> I["표·JSON·ID 출력"]
```

- 프로젝트 캐시 TTL은 1시간이고 API 페이지 크기는 100이다.
- `private` 유형은 API에 `type=private`을 보내며, 검색어는 프로젝트 코드에서 대소문자를 구분하지 않고 찾는다.

### `post list`와 `post search`

```mermaid
flowchart TD
    A["프로젝트와 조건 입력"] --> V{"명령 종류"}
    V -->|list| W{"기간·상위 업무 형식 검증"}
    W -->|실패| X["종료 코드 3"]
    W -->|통과| B["프로젝트 해석"]
    V -->|search| B
    B --> M{"멤버·상위 업무·태그 조건"}
    M -->|예| N["멤버·업무·태그 ID 병렬 해석"]
    M -->|아니오| E{"명령 종류"}
    N --> E
    E -->|list| F["GET projects/{id}/posts"]
    E -->|search| G["GET projects/{id}/posts?subjects"]
    F --> H{"--all 과 다음 페이지"}
    H -->|예| F
    H -->|아니오| I["결과 모으기"]
    G --> I
    I --> J["표·JSON·ID 출력"]
```

- 프로젝트 해석이 실패하거나 이름이 여러 프로젝트와 맞으면 후보를 보여 주고 종료 코드 3으로 끝난다. 15자리 이상 숫자는 프로젝트 ID로 바로 쓴다.
- `list`의 기본 페이지는 0, 크기는 20이다. `--all`은 크기 100으로 전체 페이지를 읽는다.
- `list`의 `--created`·`--updated`는 설정을 읽기 전에 검증한다. 날짜만 준 끝점은 그 날짜의 지역 offset으로 `00:00:00`·`23:59:59`까지 넓히고, `~B`는 시작을 `1970-01-01T00:00:00Z`로, `A~`는 끝을 `2999-12-31T23:59:59Z`로 채워 `A~B`로 보낸다. 뒤집힘 검사는 채운 뒤에 한다. `prev-<N>d`는 N이 1 이상이면 그대로 보내고 `prev-0d`는 거부한다. 형식이 틀리거나 시작이 끝과 같거나 뒤면 종료 코드 3이다.
- `list`의 멤버·상위 업무·태그 해석은 서로 기다리지 않고 함께 돈다. 이름 입력이 있으면 그 전에 멤버 목록 캐시를 한 번 채워, 이름마다 목록을 다시 받지 않게 한다. `me`는 대소문자를 가리지 않고 내 정보는 한 번만 조회한다.
- `list`의 `--order`는 `src/commands/post/list.ts` 의 `POST_LIST_ORDERS` 에 있는 값만 받는다. 목록 밖의 값은 옵션 파싱 단계에서 거부된다.
- `list`의 `--from`·`--to`·`--cc`는 옵션마다 한 명이다. 설정을 읽기 전에 같은 옵션을 두 번 줬으면 종료 코드 3이고, 값을 trim해 빈 값이나 공백만 있는 값이면 종료 코드 3이다. trim한 값에서 `me`를 API 키 주인으로, 그 밖의 값은 id·이메일·프로젝트 멤버 이름 순으로 해석한다. 찾지 못하면 그 옵션과 값을 알리고 목록을 조회하지 않는다. `--parent`는 형식을 설정을 읽기 전에 검증한다. 15자리 미만 숫자는 그 프로젝트의 업무 번호로, `project/번호`는 그 프로젝트의 업무 번호로 찾아 postId로 바꾸고, 15자리 이상 숫자는 postId로 그대로 쓴다. 그 밖의 값은 종료 코드 3이다.
- 두 명령 모두 기본으로 생성 시각 내림차순으로 요청한다. `list`는 `--order`로 바꿀 수 있다. 태그 캐시 TTL은 24시간이고 페이지 크기는 100이다.

### `post list --all-projects`

```mermaid
flowchart TD
    A["필터와 대량 조회 옵션"] --> B{"프로젝트 인자·태그·상위 업무·이름"}
    B -->|함께 있음| X["종료 코드 3"]
    B -->|통과| C["공용·개인 프로젝트 캐시"]
    C -->|없음| D["GET projects, type=private"]
    C -->|있음| E["프로젝트마다 GET posts"]
    D --> E
    E --> F{"상한"}
    F -->|도달| G["모은 결과 출력 후 종료 코드 6"]
    F -->|남음| H["합치고 정렬해 출력"]
```

- 프로젝트 횡단 목록 API 는 없다. 속한 공용·개인 프로젝트를 캐시에서 읽고, 없으면 그 목록 GET 도 간격과 상한 안에서 호출한다 ([ADR-087](adr/087-bulk-read-commands.md)).
- `--to`·`--from`·`--cc` 는 `me`, 멤버 id, 이메일만 받는다. 값은 프로젝트 요청의 `toMemberIds`·`fromMemberIds`·`ccMemberIds` 로 보낸다.
- `--exclude-closed` 는 `postWorkflowClasses=backlog,registered,working` 을 보내고, 응답에서 `closed` 인 업무를 한 번 더 뺀다.
- 기본 간격은 250ms, 동시 1개, 호출 상한 80이다. 캐시가 따뜻하면 호출 수는 프로젝트 수와 같다.

### `post get`

```mermaid
flowchart TD
    A["대상 지정"] --> B{"입력 형태"}
    B -->|id·URL| C["GET project/v1/posts/{postId}"]
    B -->|project number| D["프로젝트 해석"]
    D --> E["GET projects/{id}/posts?postNumber"]
    C & E --> F["GET projects/{id}/posts/{postId}"]
    F --> G{"태그 이름 연결"}
    G -->|필요| H["태그 캐시 조회"]
    G -->|불필요| I["표·JSON 출력"]
    H --> I
```

- `--id`, `--url`, 위치 인자를 함께 쓰거나 필요한 값이 없으면 종료 코드 3으로 끝난다.
- 일반 출력은 태그 이름 연결에 실패해도 경고 후 ID를 남긴다. `--json --with-tag-names`는 연결 실패를 오류로 처리한다.
- `--with-tag-names`를 `--json` 없이 주면 효력이 없다는 경고를 내며, 일반 출력은 원래 태그 이름을 연결한다.

## 업무 생성 흐름

### `post create`

```mermaid
flowchart TD
    A["생성 입력"] --> B["프로젝트 해석"]
    B --> C{"템플릿 지정"}
    C -->|예| D["템플릿 목록·상세 조회"]
    C -->|아니오| E["제목·본문 조합"]
    D --> E
    E --> F["멘션·업무 링크 조합"]
    F --> G["멤버·태그·부모·마일스톤 해석"]
    G --> H{"dry-run"}
    H -->|예| I["요청 예정값 출력"]
    H -->|아니오| J["POST projects/{id}/posts"]
    J --> K{"워크플로우 지정"}
    K -->|예| L["POST set-workflow"]
    K -->|아니오| M["생성 결과 출력"]
    L --> M
```

- 제목이 사용자 입력과 템플릿 모두에 없으면 종료 코드 3으로 끝난다. 사용자 입력은 템플릿의 제목·본문·담당자·참조자·태그보다 우선한다.
- 그룹 멘션은 공개 프로젝트 코드가 있어야 만들 수 있다. 멤버·그룹·태그·부모·마일스톤이 없거나 모호하면 후보와 함께 종료 코드 3으로 끝난다.
- 템플릿·태그·마일스톤·멤버 그룹 캐시 TTL은 24시간이다. 템플릿 상세는 `interpolation=true`로 조회한다.
- 생성 뒤 워크플로우 변경이 실패하면 생성된 업무는 남고, 경고와 업무 ID를 출력한 뒤 성공으로 끝난다.

## 업무 수정 흐름 ($EDITOR)

### 대화형 `post edit`

```mermaid
flowchart TD
    A["수정 대상 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> B2["GET projects/{id}/posts/{postId}"]
    B2 --> C["멤버 캐시 준비"]
    C --> D["YAML 머리말과 본문 생성"]
    D --> E["편집기 실행"]
    E --> F{"내용 변경"}
    F -->|아니오| G["변경 없음 출력"]
    F -->|예| H["머리말·첨부 참조 검증"]
    H --> I["멤버 해석"]
    I --> J["PUT projects/{id}/posts/{postId}"]
    J --> K["수정 결과 출력"]
```

- `$EDITOR`가 없으면 API 수정 전에 오류로 끝난다.
- 본문에서 기존 첨부 참조가 사라지면 경고하고 확인한다. 비대화형 환경에서는 `--no-confirm`이 없으면 종료 코드 3으로 끝난다.
- 대화형 경로에서는 멘션, 업무 링크, 상위 업무 옵션을 적용하지 않고 경고한다.

### 비대화형 `post edit`

```mermaid
flowchart TD
    A["수정 옵션 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> B2["GET projects/{id}/posts/{postId}"]
    B2 --> C["본문·참여자·태그 병합"]
    C --> D["필수 태그와 첨부 참조 검증"]
    D --> E{"dry-run"}
    E -->|예| F["요청 예정값 출력"]
    E -->|아니오| G["PUT projects/{id}/posts/{postId}"]
    G --> H{"상위 업무 지정"}
    H -->|예| I["POST set-parent-post"]
    H -->|아니오| J["수정 결과 출력"]
    I --> J
```

- 제목, 본문, 본문 파일, 태그, 담당자·참조자 변경, MIME 형식 중 하나가 있어야 비대화형 경로로 들어간다. 멘션, 그룹 멘션, 업무 링크, 상위 업무만 단독으로 지정하면 대화형 경로로 들어가며 해당 옵션을 적용하지 않고 경고한다.
- HTML 업무에서 마크다운 멘션이나 업무 링크를 넣으면 API 호출 전에 종료 코드 3으로 끝난다.
- MIME 형식만 바꾸면 본문을 변환하지 않는다는 경고를 내고 기존 본문을 그대로 보낸다.
- 업무 수정 후 상위 업무 설정이 실패하면 앞선 수정은 남으며, 부분 성공 경고를 내고 오류로 끝난다.

### `post replace`

```mermaid
flowchart TD
    A["old·new 입력"] --> B{"입력 검증<br/>stdin 중복·빈 old·old=new"}
    B -->|실패| X["종료 코드 3"]
    B -->|통과| C["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    C --> D["GET projects/{id}/posts/{postId}"]
    D --> E{"일치 개수"}
    E -->|0| X
    E -->|2 이상, --all 없음| X
    E -->|1 또는 --all| F{"dry-run"}
    F -->|예| G["바뀌는 줄 출력"]
    F -->|아니오| H["첨부 참조 누락 검증"]
    H --> I["PUT projects/{id}/posts/{postId}"]
    I --> J["치환 개수 출력"]
```

- 입력 검증은 설정 조회와 대상 해석보다 먼저 한다. 옵션 조합이 틀렸거나, old 와 new 가 함께 stdin 을 쓰거나, 파일 경로가 비었거나, 파일이 없거나, old 가 비었거나, 파일·stdin 으로 읽은 new 가 비었거나(삭제는 인자 `--new ""` 로만), old 와 new 가 같으면 API 를 부르지 않는다. 조합 검사는 stdin 을 읽기 전에 끝낸다.
- dry-run 출력은 바뀐 줄만 낸다. 긴 줄은 바뀐 곳 앞뒤 80자만 남기고 `...` 로 줄인다. `--json` 의 `hunks` 는 줄 전체다.
- 대상 해석은 스피너 밖에서 하고, 조회와 PUT 은 각각 스피너 안에서 실패해도 스피너를 멈춘다. 첨부 누락 확인은 두 스피너 사이에서 받는다.
- PUT 에는 치환한 본문과 함께 기존 제목·우선순위·마감·담당자·참조자·본문 형식을 그대로 싣는다. 태그는 싣지 않아 서버가 유지한다.
- 첨부 참조가 사라지면 경고하고 확인한다. 비대화형 환경에서는 `--no-confirm` 이 없으면 종료 코드 3 으로 끝난다. dry-run 은 확인하지 않는다.
- GET 과 PUT 사이에 다른 사람이 본문을 고치면 그 수정을 덮어쓴다 ([ADR-065](adr/065-body-partial-replace.md)).

## 캐시 흐름

### 조회 명령의 캐시 사용

```mermaid
flowchart TD
    A["캐시 대상 조회"] --> B{"파일이 있고 TTL 이내"}
    B -->|예| C["캐시 결과 반환"]
    B -->|아니오| D["API 페이지 조회"]
    D --> E["캐시 파일 저장"]
    E --> F["조회 결과 반환"]
```

- 엔티티별 TTL은 [data-schema](data-schema.md)의 「TTL 설계 근거」 표가 소유한다.
- 설정의 API 키, API 주소, 인증 방식, 세션 쿠키가 바뀌거나(웹 방식은 테넌트명도), 읽지 못한 기존 설정을 `setup`으로 교체하면 전체 캐시를 지운다. 판정 규칙은 [data-schema](data-schema.md)의 「캐시 전체가 무효해지는 조건」이 소유한다. 태그 생성·그룹 변경 뒤에는 해당 프로젝트 태그 캐시만 지운다.

### `cache clear`와 `cache refresh`

```mermaid
flowchart TD
    A["clear 또는 refresh"] --> B["캐시 디렉터리 삭제"]
    B -->|성공·없음| C["완료 출력"]
    B -->|실패| D["종료 코드 5"]
```

- 두 명령 모두 API를 호출하지 않고 캐시 파일만 지운다. `refresh`는 다음 조회 때 API에서 다시 채우게 하는 이름이다.
- 명시적인 캐시 삭제가 실패하면 경고로 넘기지 않고 종료 코드 5로 끝난다.

## 멤버 조회 흐름 ([ADR-021](adr/021-member-command-creator-enrich.md))

### `member list`와 `project members`

```mermaid
flowchart TD
    A["프로젝트 입력"] --> B["프로젝트 해석"]
    B --> C{"멤버 캐시 유효"}
    C -->|예| D["캐시 읽기"]
    C -->|아니오| E["GET projects/{id}/members"]
    E --> F["각 ID로 GET common/v1/members/{id}"]
    F --> G["멤버 캐시 저장"]
    D & G --> H["ID와 이름 출력"]
```

- 멤버 캐시 TTL은 1시간이고 프로젝트 멤버 API 페이지 크기는 100이다.
- 개별 상세 조회가 실패한 멤버는 이름을 비운 채 목록에 남긴다. 이 목록은 이메일을 출력하지 않는다.

### `member get`과 `member search`

```mermaid
flowchart TD
    A["조회 조건 입력"] --> B{"명령 종류"}
    B -->|get| C["GET common/v1/members/{id}"]
    B -->|search| D["조건 조합 검증"]
    D --> E["GET common/v1/members"]
    C --> G{"--with-org 이고 --quiet 만 주지 않았나"}
    G -->|예| H["POST calendar/v1/fetch-busy-hours"]
    G -->|아니오| F
    H --> F
    E --> F["표·JSON·ID 출력"]
```

- `member get --with-org` 은 바쁨 시간 조회 응답의 `member` 에서 회사·부서·직책을 꺼낸다. 조회가 실패하거나 응답에 그 멤버가 없으면 출력 없이 끝낸다 ([ADR-079](adr/079-member-get-with-org.md)).

- 검색 조건이 하나도 없거나 위치 이름과 이메일·사용자 코드 조건을 함께 주면 종료 코드 3으로 끝난다.
- 검색 페이지는 0 이상으로, 크기는 1에서 100 사이로 맞춘 뒤 API에 보낸다.

### `project groups`

```mermaid
flowchart TD
    A["프로젝트 입력"] --> B["프로젝트 해석"]
    B --> C{"그룹 캐시 유효"}
    C -->|예| D["캐시 읽기"]
    C -->|아니오| E["GET projects/{id}/member-groups"]
    E --> F["전체 페이지를 펼쳐 캐시 저장"]
    D & F --> G["표·JSON·ID 출력"]
```

- 멤버 그룹 캐시 TTL은 24시간이고 API 페이지 크기는 100이다.

## 댓글 흐름

### `post comment list`, `latest`, `get`

```mermaid
flowchart TD
    A["댓글 조회 입력"] --> B["옵션과 대상 검증"]
    B --> B2["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B2 --> C{"명령 종류"}
    C -->|get| D["GET logs/{logId}"]
    C -->|latest| E["GET logs?size=count"]
    C -->|list| F{"since 지정"}
    F -->|예| G["100개씩 최신순 조회"]
    F -->|아니오| H["GET logs?page&size&order"]
    D & E & G & H --> I{"JSON 출력"}
    I -->|예| J["원본 출력"]
    I -->|아니오| K["발신자 이름 보강 후 출력"]
```

- `latest` 개수는 1에서 100 사이다. `latest`와 페이지·크기·정렬·기간 조건을 함께 쓰면 종료 코드 3으로 끝난다.
- `since`는 100개씩 최신순으로 읽다가 기준보다 오래된 댓글을 만나면 멈춘다. 오름차순 출력은 모은 뒤 뒤집는다.
- 이름 보강이 실패하면 경고하고 멤버 ID를 남긴다. JSON은 파이프라인 호환을 위해 원본을 유지한다.

### `post comment add`

```mermaid
flowchart TD
    A["본문 입력"] --> B{"본문 제공"}
    B -->|아니오| C["편집기 실행"]
    B -->|예| D["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    C -->|빈 본문| E["변경 없이 종료"]
    C -->|본문 있음| D
    D --> F["멘션·업무 링크 조합"]
    F --> G{"dry-run"}
    G -->|예| H["요청 예정값 출력"]
    G -->|아니오| I["POST posts/{postId}/logs"]
    I --> J["생성 결과 출력"]
```

- HTML 댓글에 마크다운 멘션이나 업무 링크를 넣으면 종료 코드 3으로 끝난다.

### `post comment edit`

```mermaid
flowchart TD
    A["댓글 대상 입력"] --> A2["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    A2 --> B["GET posts/{postId}/logs"]
    B --> C["댓글 ID 찾기"]
    C --> D{"본문 또는 MIME 제공"}
    D -->|아니오| E["편집기 실행"]
    D -->|예| H{"dry-run"}
    E -->|변경 없음| G["변경 없이 종료"]
    E -->|변경 있음| H
    H -->|예| I["요청 예정값 출력"]
    H -->|아니오| F["첨부 참조 검증"]
    F --> J["PUT logs/{logId}"]
    J --> K["수정 결과 출력"]
```

- 댓글 ID를 찾지 못하면 오류 메시지를 쓰고 종료 코드 1로 끝난다.
- MIME 형식만 바꾸면 기존 본문을 다시 보낸다. HTML과 마크다운 합성 옵션을 함께 쓰면 종료 코드 3으로 끝난다.
- 기존 첨부 참조가 사라지면 업무 수정과 같은 확인 정책을 적용한다.

### `post comment delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B{"yes 지정"}
    B -->|아니오| C["TTY 확인"]
    B -->|예| D["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    C -->|거절| E["취소 출력"]
    C -->|승인| D
    D --> F["DELETE logs/{logId}"]
    F --> G["삭제 결과 출력"]
```

- `--yes`가 없는 비대화형 환경에서는 설정이나 API를 읽기 전에 종료 코드 3으로 끝난다.
- 확인의 기본값은 아니오이며, 거절은 API를 호출하지 않고 성공으로 끝난다.

## 댓글 첨부파일 흐름 ([ADR-024](adr/024-comment-file-synthesis.md))

### `post comment file list`

```mermaid
flowchart TD
    A["댓글 대상 입력"] --> A2["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    A2 --> B["GET logs/{logId}"]
    B --> C["응답 파일과 본문 참조 합치기"]
    C --> D{"파일 존재"}
    D -->|예| E["GET posts/{postId}/files"]
    D -->|아니오| F["빈 목록 출력"]
    E -->|성공| G["이름·크기·MIME 보강"]
    E -->|실패| H["경고 후 원본 유지"]
    G & H --> I["목록 출력"]
```

- 댓글 응답의 파일과 본문 `/files/{id}` 참조를 ID 기준으로 합친다. 메타데이터 보강 실패는 목록 조회를 실패시키지 않는다.

### `post comment file upload`

```mermaid
flowchart TD
    A["댓글과 파일 입력"] --> A2["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    A2 --> B["GET logs/{logId}"]
    B --> C{"댓글이 HTML"}
    C -->|예| D["종료 코드 3"]
    C -->|아니오| E["POST posts/{postId}/files"]
    E --> F["본문에 파일 참조 추가"]
    F --> G["PUT logs/{logId}"]
    G --> H["업로드 결과 출력"]
```

- 이미지 확장자는 이미지 마크다운으로, 나머지는 일반 링크로 본문에 추가한다.
- 파일 업로드 뒤 댓글 수정이 실패하면 참조되지 않은 파일이 업무에 남는다. 정리 방법을 경고하고 0이 아닌 종료 코드로 끝난다.

### `post comment file download`

```mermaid
flowchart TD
    A["댓글·파일 ID 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> C["GET files/{fileId}?media=raw"]
    C --> D["리다이렉트 URL 다운로드"]
    D --> E["안전한 파일명으로 저장"]
    E --> F["저장 경로 출력"]
```

- 댓글 ID는 입력 형태를 통일하기 위해 받지만 다운로드 API 경로에는 쓰지 않는다.

### `post comment file delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B["공통 삭제 확인"]
    B --> B2["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B2 --> C["GET logs/{logId}"]
    C --> D{"본문 참조 존재"}
    D -->|아니오| E["종료 코드 3"]
    D -->|예| F["참조를 뺀 본문 PUT"]
    F --> G["DELETE posts/{postId}/files/{fileId}"]
    G --> H["삭제 결과 출력"]
```

- HTML 댓글에서도 과거 CLI가 남긴 마크다운 참조를 찾아 제거한다.
- 본문 수정과 파일 삭제는 원자적이지 않다. 어느 단계에서 실패했는지와 남은 정리 작업을 경고하고 오류로 끝난다.

## 참조자(cc) / 담당자(to) 변경 흐름 ([ADR-025](adr/025-post-cc-to-member-group.md))

### `post create`의 참여자 처리

```mermaid
flowchart TD
    A["멤버·그룹 입력"] --> B["프로젝트 멤버·그룹 캐시 조회"]
    B --> C["이름·이메일·ID 해석"]
    C --> D["그룹 멤버 펼치기"]
    D --> E["중복 제거"]
    E --> F["POST 요청의 to·cc 구성"]
```

- 15자리 이상 숫자는 조직 멤버 ID로 바로 쓰고, 이메일은 정확히 일치해야 한다. 이름·그룹 코드의 일치 결과가 여러 개면 후보와 함께 종료 코드 3으로 끝난다.

### `post edit`의 참여자 처리

```mermaid
flowchart TD
    A["기존 업무 조회"] --> B["기존 to·cc 읽기"]
    B --> C{"clear 지정"}
    C -->|예| D["기존 목록 비우기"]
    C -->|아니오| E["기존 목록 유지"]
    D & E --> F["입력 멤버·그룹 해석"]
    F --> G["추가·제거와 중복 제거"]
    G --> H["PUT 요청의 to·cc 구성"]
```

- 참여자 변경 옵션 하나만 있어도 비대화형 수정 경로로 들어간다.
- 태그 변경 옵션이 없으면 `tagIds`를 보내지 않아 기존 태그를 보존한다.

## 템플릿으로 정형 업무 생성 흐름 ([ADR-027](adr/027-post-create-template.md))

### `project templates`

```mermaid
flowchart TD
    A["프로젝트 입력"] --> B["프로젝트 해석"]
    B --> C{"템플릿 캐시 유효"}
    C -->|예| D["캐시 읽기"]
    C -->|아니오| E["GET projects/{id}/templates"]
    E --> F["전체 페이지를 캐시 저장"]
    D & F --> G["목록 출력"]
```

- 템플릿 캐시 TTL은 24시간이고 API 페이지 크기는 100이다.

### 템플릿을 지정한 `post create`

```mermaid
flowchart TD
    A["템플릿 이름 입력"] --> B["템플릿 캐시에서 해석"]
    B --> C["GET templates/{templateId}?interpolation=true"]
    C --> D["템플릿 필드 읽기"]
    D --> E["사용자 입력으로 항목별 덮어쓰기"]
    E --> F["일반 post create 흐름"]
```

- 템플릿 이름이 없거나 여러 개와 맞으면 후보와 함께 종료 코드 3으로 끝난다.
- 사용자 제목·본문·담당자·참조자·태그가 있으면 해당 템플릿 값을 대신한다.

## 상위 업무 변경 흐름 (Issue #60)

### `post edit --parent`

```mermaid
flowchart TD
    A["상위 업무 입력"] --> D["대상 업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    D --> E["PUT posts/{postId}"]
    E --> E2["상위 업무 해석"]
    E2 --> F["POST set-parent-post"]
    F --> G["수정 결과 출력"]
```

- 상위 업무는 `project/number` 또는 업무 ID로 해석한다. 없거나 모호하면 종료 코드 3으로 끝난다.
- 업무 본문 수정과 상위 업무 설정은 서로 다른 요청이다. 두 번째 요청이 실패하면 첫 번째 수정은 남고 오류로 끝난다.
- `--parent` 만 주어도 편집기를 열지 않는다. 본문을 바꾸지 않아도 첫 번째 요청이 같은 본문을 보내므로 수정 이력이 하나 남는다.
- 상위 업무 해제 API는 없어 이 명령으로 최상위 업무로 바꿀 수 없다.

## 업무 메타데이터 흐름 ([ADR-019](adr/019-post-create-metadata-options.md))

### 메타데이터를 지정한 `post create`

```mermaid
flowchart TD
    A["태그·부모·워크플로우·마일스톤 입력"] --> B["프로젝트 해석"]
    B --> C["태그·부모·마일스톤 병렬 해석"]
    C --> D["필수·단일 선택 태그 검증"]
    D --> E["POST projects/{id}/posts"]
    E --> F{"워크플로우 지정"}
    F -->|예| G["POST set-workflow"]
    F -->|아니오| H["결과 출력"]
    G --> H
```

- 태그, 마일스톤, 워크플로우 캐시 TTL은 24시간이다. 이름이 없거나 모호하면 후보와 함께 종료 코드 3으로 끝난다.
- 필수 태그 그룹이 비었거나 단일 선택 그룹에 여러 태그가 있으면 생성 API를 호출하지 않는다.

### 태그를 바꾸는 `post edit`

```mermaid
flowchart TD
    A["기존 업무 조회"] --> B["기존 태그 읽기"]
    B --> C{"tag-clear"}
    C -->|예| D["기존 태그 비우기"]
    C -->|아니오| E["기존 태그 유지"]
    D & E --> F["tag-remove 제거"]
    F --> G["tag 추가와 중복 제거"]
    G --> H["필수·단일 선택 검증"]
    H --> I["PUT posts/{postId}"]
```

- 태그 변경 옵션만으로 비대화형 수정 경로에 들어가며, 기존 제목과 본문을 함께 다시 보낸다.

## 프로젝트 태그 관리 흐름 ([ADR-041](adr/041-project-tag-write-scope.md))

### `project tags`와 `project tags list`

```mermaid
flowchart TD
    A["프로젝트 입력"] --> B["프로젝트 해석"]
    B --> C{"태그 캐시 유효"}
    C -->|예| D["캐시 읽기"]
    C -->|아니오| E["GET projects/{id}/tags"]
    E --> F["전체 페이지를 캐시 저장"]
    D & F --> G["태그 목록 출력"]
```

- 두 명령은 같은 목록 흐름을 사용한다. 태그 캐시 TTL은 24시간이고 API 페이지 크기는 100이다.

### `project tags create`

```mermaid
flowchart TD
    A["이름과 색 입력"] --> B["프로젝트 해석"]
    B --> C["이름과 6자리 색 검증"]
    C --> D["POST projects/{id}/tags"]
    D --> E["프로젝트 태그 캐시 삭제"]
    E --> F["생성 결과 출력"]
```

- 색을 생략하면 `e0e0e0`을 쓰고 앞의 `#`은 제거한다. 6자리 16진수가 아니면 종료 코드 3으로 끝난다.
- 생성 뒤 캐시 삭제가 실패해도 경고만 내고 생성은 성공으로 끝난다.

### `project tags group`

```mermaid
flowchart TD
    A["그룹 이름과 변경값 입력"] --> B["변경값 존재 검증"]
    B --> C["프로젝트와 태그 캐시 조회"]
    C --> D["그룹 해석"]
    D --> E["지정하지 않은 현재 값 유지"]
    E --> F["PUT tag-groups/{groupId}"]
    F --> G["프로젝트 태그 캐시 삭제"]
    G --> H["변경 결과 출력"]
```

- 필수 여부와 단일 선택 여부를 하나도 지정하지 않으면 종료 코드 3으로 끝난다.
- 태그가 하나도 없는 그룹은 태그 목록에서 찾을 수 없다. 캐시 삭제 실패는 경고만 남긴다.

## 업무 워크플로우 변경 흐름

### `post done`

```mermaid
flowchart TD
    A["업무 대상 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> C["POST posts/{postId}/set-done"]
    C --> D["완료 결과 출력"]
```

- 입력 형태가 충돌하거나 업무를 찾지 못하면 API 호출 전에 종료 코드 3으로 끝난다.

### `post workflow`

```mermaid
flowchart TD
    A["업무와 워크플로우 입력"] --> B["입력 형태 정규화"]
    B --> C["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    C --> D["워크플로우 캐시 조회"]
    D --> E["class 또는 이름 해석"]
    E --> F["POST posts/{postId}/set-workflow"]
    F --> G["변경 결과 출력"]
```

- 워크플로우 값이 없거나 이름이 여러 개와 맞으면 후보와 함께 종료 코드 3으로 끝난다. class는 이름보다 먼저 정확히 일치시킨다.
- 워크플로우 캐시 TTL은 24시간이다.

## 위키 흐름

### `wiki list`

```mermaid
flowchart TD
    A["목록 조건 입력"] --> B{"검색어 지정"}
    B -->|아니오| C["GET wiki/v1/wikis?page&size"]
    B -->|예| D["100개씩 전체 위키 조회"]
    D --> E["이름 부분 일치 필터"]
    C & E --> F["프로젝트 코드 지도 준비"]
    F -->|성공| G["프로젝트 코드 연결"]
    F -->|실패| H["프로젝트 ID 유지"]
    G & H --> I["목록 출력"]
```

- 검색어는 이름에서 대소문자를 구분하지 않고 찾는다. 검색과 함께 명시한 페이지·크기는 무시하고 경고한다.
- 검색 결과가 없으면 경고한 뒤 빈 목록을 출력한다. 프로젝트 코드 조회가 실패해도 위키 목록은 실패시키지 않는다.

### `wiki pages`

```mermaid
flowchart TD
    A["프로젝트와 부모 입력"] --> B["프로젝트 해석"]
    B --> C["프로젝트의 wikiId 해석"]
    C --> D["GET wikis/{wikiId}/pages"]
    D --> E["목록 출력"]
```

- 프로젝트에 위키가 없으면 종료 코드 3으로 끝난다. 부모 페이지가 있으면 `parentPageId`로 보낸다.

### `wiki tree`

```mermaid
flowchart TD
    A["프로젝트와 깊이 입력"] --> B["깊이 검증"]
    B --> C["wikiId 해석"]
    C --> D["최상위 페이지 GET"]
    D --> E{"깊이 도달 또는 자식 없음"}
    E -->|아니오| F["현재 레벨 자식 병렬 GET"]
    F --> E
    E -->|예| G["계층 트리 출력"]
```

- 깊이는 1 이상의 정수여야 하며 아니면 종료 코드 3으로 끝난다.
- 같은 레벨의 자식 조회는 10개씩 병렬로 처리한다.

### `wiki page get`

```mermaid
flowchart TD
    A["페이지 대상 입력"] --> B{"입력 형태"}
    B -->|URL| C["URL에서 wikiId·pageId 추출"]
    B -->|id와 project| D["프로젝트에서 wikiId 해석"]
    B -->|id만| E["GET wiki/v1/pages/{pageId}<br/>wikiId 해석"]
    B -->|project pageId| D
    C & D --> F["GET wikis/{wikiId}/pages/{pageId}"]
    E --> F
    F --> G["페이지 출력"]
```

- 입력 형태가 충돌하거나 빠지면 종료 코드 3으로 끝난다. 15자리 이상 숫자 프로젝트 값은 프로젝트 ID로 바로 쓴다.
- `dooray://.../pages/{pageId}`에서 앞 숫자는 프로젝트 ID가 아니다. 페이지 ID만 `--id`에 주는 경로를 사용한다.

### `wiki page create`

```mermaid
flowchart TD
    A["프로젝트와 페이지 입력"] --> B["wikiId 해석"]
    B --> C{"부모 지정"}
    C -->|예| D["입력 부모 사용"]
    C -->|아니오| E["위키 캐시에서 홈 페이지 해석"]
    D & E --> F["POST wikis/{wikiId}/pages"]
    F --> G["생성 결과 출력"]
```

- 본문이 없으면 빈 본문으로 생성한다. 위키 캐시 TTL은 24시간이다.

### `wiki page edit`

```mermaid
flowchart TD
    A["수정 입력"] --> B["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    B --> C{"제목·본문·MIME 제공"}
    C -->|없음| D["페이지 GET 후 편집기 실행"]
    D -->|변경 있음| E["PUT pages/{pageId}"]
    D -->|변경 없음| F["변경 없이 종료"]
    C -->|있음| G{"변경 조합"}
    G -->|제목만| H["PUT pages/{pageId}/title"]
    G -->|본문만| I["현재 MIME GET"]
    G -->|MIME만| J["현재 본문 GET"]
    G -->|본문과 MIME| M["PUT pages/{pageId}/content"]
    G -->|제목과 본문| N["현재 MIME GET"]
    G -->|제목과 MIME| O["현재 본문 GET"]
    G -->|제목·본문·MIME| E
    I & J --> M
    N & O --> E
    E & H & M --> K["수정 결과 출력"]
```

- 본문과 MIME을 함께 주면 기존 페이지를 조회하지 않고 콘텐츠를 수정한다. 둘 중 하나만 주면 빠진 값을 조회한다.
- MIME만 지정했거나 제목과 MIME만 지정했는데 기존 본문이 없으면 PUT하지 않고 종료 코드 3으로 끝난다.
- 편집기 내용이 바뀌지 않으면 API를 호출하지 않는다.

### `wiki page replace`

```mermaid
flowchart TD
    A["old·new 입력"] --> B{"입력 검증"}
    B -->|실패| X["종료 코드 3"]
    B -->|통과| C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["GET wikis/{wikiId}/pages/{pageId}"]
    D --> E{"일치 개수"}
    E -->|0| X
    E -->|2 이상, --all 없음| X
    E -->|1 또는 --all| F{"dry-run"}
    F -->|예| G["바뀌는 줄 출력"]
    F -->|아니오| H["첨부 참조 누락 검증"]
    H --> I2["PUT pages/{pageId}/content"]
    I2 --> I["치환 개수 출력"]
```

- 입력 검증은 `post replace` 와 같고 대상 해석보다 먼저 한다.
- 본문이 없는 페이지는 일치 0건으로 끝난다.
- 제목은 보내지 않는다. 본문 형식은 조회한 값을 그대로 싣는다.
- 첨부·인라인 이미지 참조가 사라지면 `post replace` 와 같이 경고하고 확인한다. 비대화형 환경에서는 `--no-confirm` 이 없으면 종료 코드 3 으로 끝난다.

### `wiki page delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B["공통 삭제 확인"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["DELETE wikis/{wikiId}/pages/{pageId}"]
    D --> E["삭제 결과 출력"]
```

- 확인은 설정·대상 해석보다 먼저 한다. 자식 페이지는 서버가 삭제한 페이지의 부모로 다시 연결한다.

### `wiki page move`

```mermaid
flowchart TD
    A["페이지·새 부모 입력"] --> B["옵션 조합 검증"]
    B --> C["현재 페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D{"대상 위키 지정"}
    D -->|이름·코드| E["대상 wikiId 해석"]
    D -->|숫자 ID·없음| F["대상 또는 현재 wikiId 사용"]
    E & F --> G["POST pages/{pageId}/move"]
    G --> H["이동 결과 출력"]
```

- 새 부모는 필수다. 특정 앞 페이지와 맨 앞 배치를 함께 지정하면 종료 코드 3으로 끝난다.
- 하위 페이지도 기본으로 함께 옮긴다. 제외 옵션은 `withChildren=false`, 맨 앞 배치는 `beforePageId=0`으로 보낸다.

## 메신저 흐름

### `messenger send`

```mermaid
flowchart TD
    A["수신자와 본문 입력"] --> B{"수신자 형태"}
    B -->|15자리 이상 ID| C["GET common/v1/members/{id}"]
    B -->|이메일| D["GET common/v1/members 검색"]
    B -->|그 밖| E["종료 코드 3"]
    C & D --> F["본문·파일·편집기 처리"]
    F --> G["POST messenger/v1/channels/direct-send"]
    G --> H["전송 결과 출력"]
```

- 수신자와 비어 있지 않은 본문은 필수다. 이메일 검색은 정확히 한 멤버와 일치해야 한다.
- 편집기에서 빈 본문이 나오면 취소가 아니라 종료 코드 3으로 끝난다.

### `messenger channel-send`

```mermaid
flowchart TD
    A["대화방과 본문 입력"] --> B{"대화방 값"}
    B -->|15자리 이상 ID| C["ID 바로 사용"]
    B -->|이름| D["GET messenger/v1/channels"]
    D --> E["제목 정확·부분 일치 해석"]
    C & E --> F["본문·파일·편집기 처리"]
    F --> G["POST channels/{channelId}/logs"]
    G --> H["전송 결과 출력"]
```

- 대화방 이름이 없거나 여러 개와 맞으면 후보와 함께 종료 코드 3으로 끝난다.
- 대화방과 비어 있지 않은 본문은 필수다.

### `messenger thread-send`

```mermaid
flowchart TD
    A["스레드 입력"] --> B["옵션 조합 검증"]
    B --> C["대화방 해석"]
    C --> D["본문 읽기"]
    D --> E{"기존 log 지정"}
    E -->|예| F["POST logs/{logId}/threads"]
    E -->|아니오| G["새 스레드 본문 읽기"]
    G --> H["POST channels/{channelId}/threads"]
    F & H --> I["전송 결과 출력"]
```

- 기존 로그 ID와 새 스레드 본문을 함께 주면 새 스레드 본문을 무시한다는 경고를 낸다.
- 본문과 스레드 본문 양쪽에서 표준 입력을 동시에 읽으려 하면 종료 코드 3으로 끝난다.
- API 응답에 대화방 ID가 없으면 성공 응답이어도 오류로 끝난다.

### `messenger logs`

```mermaid
flowchart TD
    A["대화방과 개수 입력"] --> B["개수 검증"]
    B --> C["대화방 해석"]
    C --> D["GET channels/{channelId}/logs?size"]
    D --> E{"출력 형식"}
    E -->|JSON| F["최신순 원본 출력"]
    E -->|표·quiet| G["오래된 순서로 뒤집기"]
    G --> H["멤버 발신자 이름 병렬 조회"]
    H --> I["표·ID 출력"]
```

- 개수는 1에서 1000 사이의 정수여야 하며 아니면 종료 코드 3으로 끝난다.
- 멤버 이름 조회가 실패하면 ID를 남긴다. 발신자가 멤버가 아니면 `sender.type`을 표시한다.
- `--before`는 숫자 메시지 ID만 받아 `logId` 쿼리로 보내고 그보다 오래된 메시지를 조회한다. 웹 방식은 지원하지 않는다 ([ADR-061](adr/061-messenger-logs-read.md)).
- API가 `hasMore=true`를 돌려주면 다음 `--before`에 넣을 메시지 ID를 stderr로 알린다. 웹 방식은 더 있다는 사실만 알린다.
- 표의 내용 칸은 `file` 필드가 있는 메시지를 `[파일] <이름> (<크기>)` 로 보인다. 마지막 `참조` 컬럼은 파일 ID와 스레드 channelId를 자르지 않고 보인다 ([ADR-072](adr/072-messenger-file-download.md)).

### `messenger my-messages`

```mermaid
flowchart TD
    A["대화방 수·로그 수·--since·--type"] --> B["GET messenger/v1/channels"]
    B --> C["보관·숨긴·비정상 방 제외, updatedAt 최신순으로 N개"]
    C --> D["ensureMe 캐시 또는 GET members/me"]
    D --> E["방마다 GET logs"]
    E --> F["내 멤버 발신만, sentAt 필터"]
    F --> G{"상한"}
    G -->|도달| H["모은 결과 출력 후 종료 코드 6"]
    G -->|남음| I["sentAt 최신순 출력"]
```

- 기본은 대화방 5개, 방마다 최근 30건이다. 호출은 목록 1회와 로그 5회이고, 내 정보 캐시가 없으면 1회가 더해져 6 또는 7회다 ([ADR-087](adr/087-bulk-read-commands.md)).
- 봇·웹훅처럼 `sender.type` 이 member 가 아닌 메시지와, 내 organizationMemberId 가 아닌 메시지는 뺀다.
- 로그를 이어 받지 않는다. `--since` 가 최근 N건보다 앞이면 stderr 로 알리고 그 이전은 가져오지 않는다.
- 기본 간격은 250ms, 동시 1개, 호출 상한 40이다.

### `messenger delete`

```mermaid
flowchart TD
    A["대화방·메시지 ID 입력"] --> B{"메시지 ID 형식"}
    B -->|숫자 아님| X["종료 코드 3"]
    B -->|숫자| C{"yes 지정"}
    C -->|아니오, 비대화형| X
    C -->|아니오, TTY| D["대화방 해석"]
    D --> E["대화방 제목·channelId·메시지 ID 확인"]
    E -->|거절| F["취소 출력"]
    E -->|승인| G["DELETE channels/{channelId}/logs/{logId}"]
    C -->|예| H["대화방 해석"]
    H --> G
    G --> I["삭제 결과 출력"]
```

- 확인과 non-TTY 동작은 [ADR-036](adr/036-delete-confirmation-policy.md) 을 따른다. 웹 방식은 지원하지 않는다.
- TTY 에서는 확인 안에서 설정을 읽고 대화방을 해석해, 확인 문구에 대화방 제목(이름으로 찾은 경우)과 channelId, 메시지 ID 를 보인다. 비대화형에서 `-y` 가 없으면 설정을 읽기 전에 끝난다. 완료 메시지에도 channelId 를 넣는다.

### `messenger channels`

```mermaid
flowchart TD
    A["--type·--search·--since·--all 입력"] --> B["--since 형식·실재성, 빈 --search 검증"]
    B -->|실패| X["종료 코드 3"]
    B --> C["GET messenger/v1/channels"]
    C --> D["보관·숨긴·비정상 방 제외, --type·--since 거름"]
    D --> E["updatedAt 내림차순 정렬"]
    E --> F{"표 모드 또는 --search"}
    F -->|예| G["제목 없는 방 참여자 이름 병렬 조회 (나 제외)"]
    G --> H["표 모드면 표시명 만들기"]
    H --> I{"--search"}
    I -->|예| J["제목 또는 참여자 이름 부분 일치로 거름"]
    I -->|아니오| K["표·JSON·ID 출력"]
    J --> K
    F -->|아니오| K
```

- API 가 `size` 를 비롯한 파라미터를 무시하고 전체를 주므로 필터와 정렬은 모두 클라이언트에서 한다.
- 기본으로 `archivedAt` 이 있는 방, 숨긴 방(`displayed: false`), `status` 가 `normal` 이 아닌 방을 뺀다. `--all` 이면 모두 남긴다(`status` 가 `deleted` 인 방도 들어온다). `displayed`·`status` 키가 없는 방은 남긴다.
- 기본 제외로 빠진 방이 있으면 이유별 수와 `--all` 안내를 stderr 한 줄로 알린다. `--type`·`--since` 로 어차피 빠질 방은 세지 않고, stdout(`--json`, `--quiet`)은 바뀌지 않는다.
- 응답에 `type` 이나 `id` 가 없는 방도 표가 죽지 않는다. 종류 칸과 id 칸은 비우고, `--quiet` 은 id 가 없는 방을 뺀다.
- 정렬과 `--since` 는 `updatedAt`(수정 시각) 기준이다. 표 머리도 `수정 시각` 이다.
- `--since` 는 날짜만 주면 그 날 로컬 00:00 이고, 시각을 주면 offset 이 있어야 한다. `updatedAt` 이 없는 방은 `--since` 에서 빠진다.
- 종류 열은 `direct`→`DM`, `private`→`그룹`, `me`→`나와의 대화`, `bot`→`봇` 이고, 문서에 없는 값은 원문을 그대로 보인다.
- 제목이 빈 방의 표시명은 나를 뺀 참여자 이름으로 `DM: 이름` / `그룹: 가, 나, 다 외 N명` / `봇: 가, 나 외 N명` 이고, `me` 방은 `나와의 대화` 다. 문서에 없는 type 은 그룹 규칙에 원문 type 을 접두로 쓴다. 이름을 하나도 얻지 못하면 `(상대 미확인)` / `(참여자 미확인)` 으로 둔다.
- 나는 목록 응답의 `me` 로 가리고 조회하지 않는다. `me` 가 빠진 방이 있을 때만 내 정보를 조회하고, 그 조회가 실패하면 경고하고 그 방은 나를 빼지 않은 채 보인다.
- `--search` 가 없으면 방마다 표시명에 나올 앞 3명만 조회하고, 있으면 나를 뺀 모든 참여자를 조회한다.
- `--search` 는 제목이 있으면 제목, 없으면 참여자 이름 각각과 견준다. `DM:`·`외 N명` 같은 표시 문구는 대상이 아니다. 이름을 못 얻은 참여자 수는 stderr 로 알린다.
- 빈 검색어(공백만 포함)는 API 호출 전에 종료 코드 3으로 끝난다.
- `--json` 은 필터·정렬만 적용한 서버 응답이고 표시명을 넣지 않는다. `--json`·`--quiet` 에 `--search` 가 없으면 이름을 조회하지 않는다.

### `messenger file download`

```mermaid
flowchart TD
    A["대화방·파일 ID·저장 위치 입력"] --> B["--output-file 경로 검증"]
    B -->|실패| X["종료 코드 3"]
    B --> C["대화방 해석"]
    C --> D["GET channels/{channelId}/files/{fileId}"]
    D --> E{"307이고 위치 헤더 있음"}
    E -->|아니오| Y["종료 코드 1"]
    E -->|예| T{"API 주소와 같은 도메인의 https"}
    T -->|아니오| Y
    T -->|예| F["위치 URL을 인증 헤더와 함께 GET"]
    F --> G{"응답"}
    G -->|404| Z["조합 확인 안내와 종료 코드 1"]
    G -->|그 밖의 실패| Y
    G -->|성공| H["Content-Disposition 파일명으로 저장"]
    H --> I["저장 결과 출력"]
```

- 공식 API 문서에 없는 endpoint 다 ([ADR-072](adr/072-messenger-file-download.md)).
- API 서버는 대화방과 파일 조합을 검증하지 않고 항상 307을 준다. 틀린 조합, 없는 파일, 없는 대화방은 모두 위치 URL에서 본문 없는 404가 되어 서로 구분되지 않는다.
- 위치 URL 확인, 첫 응답 30초 제한, 파일 서버의 연쇄 redirect 차단은 업무·위키 첨부 다운로드와 같은 공용 처리를 거친다 ([ADR-074](adr/074-file-redirect-hardening.md)).
- 스레드에 올라온 파일은 스레드 channelId와 그 스레드가 달린 대화방 channelId 어느 쪽으로도 받아진다.
- 파일명을 헤더에서 풀지 못하면 `<fileId>.<ext>` 또는 `<fileId>` 로 저장한다. 업무 첨부와 달리 이름을 대신 찾을 목록 조회가 없다.

## 드라이브 흐름

- 목록과 업로드는 프로젝트 코드, 드라이브 링크, `--private` 로 드라이브를 정한다. 폴더 ID가 없으면 최상위 폴더를 읽는다. 목록은 모든 페이지를 합친다.
- 업로드는 대상 폴더의 같은 이름을 확인한다. 새 이름이면 새 파일로 올리고, 기존 파일 하나가 있으면 `--new-version` 을 명시한 경우에만 새 버전으로 올린다.
- 다운로드는 파일 메타를 읽은 뒤 파일이나 폴더 ZIP을 저장한다. API 키 방식은 메타에서 드라이브 ID를 얻고, 웹 방식은 메타 요청 전에 드라이브를 지정해야 한다.
- 폴더 생성과 이동은 대상 폴더의 목록에서 이름 충돌을 확인한 뒤 쓴다. 이동에서 `--new-version` 으로 합쳤다면 목적지 목록에서 합쳐진 파일의 ID와 버전을 읽는다.
- 삭제는 확인을 거쳐 휴지통으로 보내고 `--permanent` 가 있으면 영구 삭제까지 실행한다. 확인 순서와 일부 실패 처리는 [드라이브 기술 설계](features/drive-files/design.md)에 있다.

사용 예와 저장 옵션은 [드라이브 가이드](guide/drive.md)에 있다.

## 캘린더 흐름

### `calendar list`

```mermaid
flowchart TD
    A["입력 없음"] --> B["GET calendar/v1/calendars"]
    B --> C["표·JSON·ID 출력"]
```

- `event get` 에 넘길 calendar-id 를 여기서 얻는다.

### `calendar event list`

```mermaid
flowchart TD
    A["--from·--to 입력"] --> B["형식·실재성 검증"]
    B -->|실패| X["종료 코드 3"]
    B --> C{"양끝 지정"}
    C -->|둘 다 없음| D["오늘 하루"]
    C -->|한쪽만| E["준 값과 같은 날로 반대쪽 채움"]
    C -->|둘 다| F{"뒤집힘 또는 50일 초과"}
    F -->|예| X
    F -->|아니오| G["GET calendars/*/events?timeMin&timeMax"]
    D & E --> G
    G --> H{"출력 형식"}
    H -->|JSON| I["서버 순서 원본 출력"]
    H -->|표·quiet| J["시각 열 조립·출력"]
```

- `YYYY-MM-DD` 와 offset 이 붙은 ISO8601 만 받는다. 날짜만 주면 로컬 offset 으로 `--from` 은 그 날 00:00:00, `--to` 는 그 날 23:59:59 로 늘린다. 다음 날 00:00 으로 보내면 다음 날 종일 일정이 섞여 나온다.
- ISO 값을 단독으로 주면 반대쪽 경계는 그 값의 날짜와 offset 으로 세운다.
- 서버에 형식 검증이 없어 잘못된 값은 500 이 오므로, 실재하지 않는 날짜·시각·offset 은 API 호출 전에 종료 코드 3으로 끝난다.
- 한쪽만으로는 서버가 범위를 좁히지 않아 언제나 양끝을 함께 보낸다.
- 서버는 50일째 23:59:59 까지 받고 51일째 00:00 부터 400 을 주므로, `timeMax - timeMin` 이 51일 이상이면 API 호출 전에 종료 코드 3으로 끝난다. `--from 2026-01-01 --to 2026-02-20` 은 통과하고 `--to 2026-02-21` 은 거부된다.
- 표의 내 참여 열은 목록 응답의 `me.userType`·`me.status` 로 채운다. 내가 참여자가 아닌 일정은 둘 다 없어 빈 칸이다.
- 종일 일정은 `endedAt` 이 그 날을 포함하지 않아 마지막 날을 하루 앞으로 잡아 표시한다.

### `calendar event get`

```mermaid
flowchart TD
    A["calendar-id 와 event-id 입력"] --> B["GET calendars/{calendarId}/events/{eventId}"]
    B --> C{"출력 형식"}
    C -->|JSON| D["원본 출력"]
    C -->|표| E["참석자 이름·본문으로 표 출력"]
```

- calendarId 자리에 `*` 를 쓸 수 없어 두 id 가 모두 필요하다. 일정의 calendar-id 는 `event list --json` 의 `calendar.id` 에 있다.
- 참석자 이름은 응답에 들어 있어 멤버를 따로 조회하지 않는다. 이름이 없는 항목은 organizationMemberId 를 표시한다.
- 본문은 자르지 않고 줄바꿈만 살린 채 나머지 control char 를 치환해 싣는다. 비어 있으면 그 줄을 생략한다.

### `calendar event create`

```mermaid
flowchart TD
    A["캘린더·제목·시작·끝 입력"] --> B{"제목·시작 있음"}
    B -->|아니오| X["종료 코드 3"]
    B -->|예| C{"시각 형식·순서·반복 옵션 검증"}
    C -->|실패| X
    C -->|통과| D["쓸 수 있는 캘린더 해석"]
    D --> E["참석자·참조자 이름 해석"]
    E --> F{"dry-run"}
    F -->|예| G["요청 본문 출력"]
    F -->|아니오| H["POST calendars/{calendarId}/events"]
    H --> I{"응답에 id"}
    I -->|있음| J["id 출력"]
    I -->|없음| Y["종료 코드 1<br/>목록으로 확인 안내"]
```

- 검증은 설정을 읽기 전에 한다. `--start` 가 날짜만이면 종일 일정이고 `--end` 는 마지막 날(포함)이다. offset 이 붙은 일시면 일반 일정이고 `--end` 가 필수다. 형식이 섞였거나 실재하지 않거나 순서가 뒤집혔으면 종료 코드 3 이다.
- 구독 캘린더는 쓸 수 없어 이름 후보에서 뺀다. 이름이 모호하면 후보와 함께, 참석자 이름이 조직에서 모호하거나 없으면 후보와 함께 종료 코드 3 으로 끝난다.
- 본문이 없으면 편집기를 열지 않고 빈 본문으로 만든다. 서버가 `users`·`body` 키를 요구해 값이 비어도 보낸다.
- `--dry-run` 도 이름 해석까지는 실제로 조회하고 쓰기 API 만 부르지 않는다.
- 성공 응답에 id 가 없으면 일정이 만들어졌을 수 있으므로 다시 실행하기 전에 `event list` 로 확인하라는 안내와 함께 종료 코드 1 로 끝난다.

### `calendar event edit`

```mermaid
flowchart TD
    A["캘린더·일정 id·바꿀 옵션 입력"] --> D{"회차 id"}
    D -->|예| X["종료 코드 3"]
    D -->|아니오| B{"바꿀 항목·시각 짝·반복 옵션 검증"}
    B -->|실패| X
    B -->|통과| C["쓸 수 있는 캘린더 해석"]
    C --> E["참석자·참조자 이름 해석"]
    E --> F{"참석자·참조자 한쪽만 지정<br/>또는 반복 규칙 변경"}
    F -->|예| G["GET calendars/{calendarId}/events/{eventId}"]
    F -->|아니오| H
    G --> G2["기존 값으로 빈 쪽 채우기·지워질 값 경고"]
    G2 --> H{"dry-run"}
    H -->|예| I["요청 본문 출력"]
    H -->|아니오| J["PUT calendars/{calendarId}/events/{eventId}"]
    J --> K["수정 결과 출력"]
```

- 준 옵션의 항목만 보낸다. 시각은 기존 값을 읽지 않으므로 `--start` 와 `--end` 를 함께 줘야 하고, 바꿀 항목이 하나도 없으면 편집기를 열지 않고 종료 코드 3 이다.
- 반복 일정의 회차 id 로는 고칠 수 없다. 설정을 읽기 전에 종료 코드 3 으로 끝나며 원본 id 를 알려 준다.
- 참석자와 참조자는 한쪽만 주면 다른 쪽을 기존 일정에서 읽어 채운다. 반복 규칙은 빈도가 같을 때만 주지 않은 세부 값을 유지하고, 지워질 값은 다시 주는 옵션과 함께 경고한다.
- 일반 일정을 종일로 바꾸거나 알림·비공개 중 한쪽만 주면 다른 쪽이 바뀔 수 있어 경고한다.

### `calendar event delete`

```mermaid
flowchart TD
    A["캘린더·일정 id·범위 입력"] --> B{"yes 지정"}
    B -->|아니오, 비대화형| X["종료 코드 3"]
    B -->|아니오, TTY| C["캘린더 해석과 일정 조회"]
    C --> D{"반복 원본 id 를 this 로 삭제"}
    D -->|예| X
    D -->|아니오| E["제목·시각·범위 확인"]
    E -->|거절| F["취소 출력"]
    E -->|승인| G["POST calendars/{calendarId}/events/{eventId}/delete"]
    B -->|예| H["캘린더 해석"]
    H --> D2{"반복 원본 id 를 this 로 삭제"}
    D2 -->|예| X
    D2 -->|아니오| G
    G --> I["삭제 결과 출력"]
```

- 확인의 기본값은 아니오이며, `--yes` 가 없는 비대화형 환경에서는 설정을 읽기 전에 종료 코드 3 으로 끝난다 ([ADR-036](adr/036-delete-confirmation-policy.md)).
- `--scope` 는 `this`(기본, 그 회차만), `from-this`(그 회차부터), `all`(반복 전체)이다. 반복 일정의 원본 id 에 `this` 를 주면 서버가 반복 전체를 지우므로 확인을 묻기 전에, `--yes` 일 때도 API 호출 전에 종료 코드 3 으로 막는다.
- 확인 문구에 제목과 시각을 보이려고 일정을 한 번 조회한다.

### `stream list`

```mermaid
flowchart TD
    A["--size·--before·--since·--unread·--all·--with-changes 입력"] --> B{"옵션 검증"}
    B -->|실패| X["종료 코드 3"]
    B -->|통과| C["GET common/v1/streams"]
    C --> D{"--all 또는 --since"}
    D -->|아니오| E["한 페이지 출력<br/>다음 커서 stderr 안내"]
    D -->|예| F{"빈 페이지 또는 since 보다 오래된 커서"}
    F -->|아니오| C
    F -->|예| G["모은 항목 출력"]
```

- 기본은 한 페이지만 받고 다음 페이지 커서를 stderr 로 알린다. `--all` 은 빈 배열이 올 때까지 넘기고, `--since` 는 응답 커서가 기준보다 60초 넘게 앞서면 멈춘다. 페이지 상한은 1000이다. 규칙의 원본은 [ADR-078](adr/078-stream-list.md) 이다.
- 429 가 재시도 3회 뒤에도 남으면 종료 코드 6 으로 끝난다.
- 웹 방식은 `GET common/v1/streams` 대신 `GET /v2/wapi/streams` 를 부른다. 출력 뒤 변경 기록 건수를 stderr 로 안내한다(웹 방식, 옵션이 없을 때). `--with-changes` 는 웹 방식에서만 동작하고, 공개 API 방식에서는 경고하고 무시한다. 규칙의 원본은 [ADR-083](adr/083-web-only-stream-elements.md) 이다.


## 위키 페이지 첨부파일 흐름 (Issue #70, [ADR-029](adr/029-wiki-page-file-multipart-order.md))

### `wiki page file list`

```mermaid
flowchart TD
    A["페이지 대상 입력"] --> B["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    B --> C["GET wikis/{wikiId}/pages/{pageId}"]
    C --> D["일반 파일과 인라인 이미지 합치기"]
    D --> E["목록 출력"]
```

- 일반 첨부와 인라인 이미지를 같은 목록으로 출력한다.

### `wiki page file upload`

```mermaid
flowchart TD
    A["페이지·파일·유형 입력"] --> B["유형 검증"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["type 뒤 file 순서로 폼 구성"]
    D --> E["POST pages/{pageId}/files"]
    E -->|307| F["리다이렉트 URL에 다시 POST"]
    E -->|성공| G["업로드 결과 출력"]
    F --> G
```

- 유형은 `general` 또는 `inline_image`만 받으며, 그 밖의 값은 종료 코드 3으로 끝난다.
- 307 리다이렉트 뒤에도 새 폼을 만들고 `type`, `file` 순서를 유지한다.
- 인라인 이미지 성공 출력에는 본문에 넣을 마크다운 조각을 함께 넣는다.

### `wiki page file download`와 `download-all`

```mermaid
flowchart TD
    A["다운로드 입력"] --> B["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    B --> C{"단일 또는 전체"}
    C -->|단일| D["GET files/{fileId}"]
    C -->|전체| E["페이지 GET 후 파일 목록 합치기"]
    E --> F["각 파일을 차례로 GET"]
    D & F --> G["307 URL에서 파일 받기"]
    G --> H["안전한 파일명으로 저장"]
    H --> I["저장 결과 출력"]
```

- 다운로드 API가 307이 아닌 상태를 돌려주거나 위치 헤더가 없으면 종료 코드 1로 끝난다.
- 전체 다운로드는 일반 첨부와 인라인 이미지를 모두 받는다. 일부 파일이 실패하면 나머지를 계속 받은 뒤 종료 코드 1로 끝난다.

### `wiki page file delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B["공통 삭제 확인"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["DELETE pages/{pageId}/files/{fileId}"]
    D --> E["삭제 결과 출력"]
```

- 확인을 거절하면 페이지 해석이나 API 호출 없이 성공으로 끝난다.

## 위키 페이지 댓글 흐름

### `wiki page comment list`와 `latest`

```mermaid
flowchart TD
    A["페이지와 조회 범위 입력"] --> B["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    B --> C{"명령 종류"}
    C -->|list| D["GET comments?page&size"]
    C -->|latest| E["GET comments?page=0&size=1"]
    D --> F["목록 출력"]
    E -->|결과 있음| G["댓글 출력"]
    E -->|결과 없음| H["댓글 없음 출력"]
```

- `list`는 `latest` 값이 있으면 그 값을 크기로 쓰고, 아니면 명시한 크기나 기본값 20을 쓴다. 코드에서 크기 상한을 별도로 검사하지 않는다.

### `wiki page comment get`

```mermaid
flowchart TD
    A["페이지·댓글 대상 입력"] --> B["입력 형태 해석"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["GET comments/{commentId}"]
    D --> E["댓글 출력"]
```

- 프로젝트·페이지·댓글 위치 인자와 ID·URL 옵션의 조합이 맞지 않으면 종료 코드 3으로 끝난다.

### `wiki page comment add`

```mermaid
flowchart TD
    A["본문 입력"] --> B["입력 충돌 검증"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D{"본문 제공"}
    D -->|아니오| E["편집기 실행"]
    D -->|예| F["POST pages/{pageId}/comments"]
    E -->|빈 본문| G["변경 없이 종료"]
    E -->|본문 있음| F
    F --> H["생성 결과 출력"]
```

- 본문과 본문 파일을 함께 주는 등 입력이 충돌하면 API 호출 전에 종료 코드 3으로 끝난다.

### `wiki page comment edit`

```mermaid
flowchart TD
    A["댓글 대상 입력"] --> B["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    B --> C["GET comments/{commentId}"]
    C --> D{"새 본문 제공"}
    D -->|아니오| E["편집기 실행"]
    D -->|예| F["PUT comments/{commentId}"]
    E -->|빈 값·변경 없음| G["변경 없이 종료"]
    E -->|변경 있음| F
    F --> H["수정 결과 출력"]
```

- 편집기 결과가 비었거나 기존 본문과 같으면 수정 API를 호출하지 않는다.

### `wiki page comment delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B["공통 삭제 확인"]
    B --> C["페이지 해석<br/>ID만: GET wiki/v1/pages/{pageId}"]
    C --> D["DELETE comments/{commentId}"]
    D --> E["삭제 결과 출력"]
```

- 확인은 페이지와 댓글 입력 해석보다 먼저 한다.

## 피드백 흐름 ([ADR-022](adr/022-feedback-gh-cli.md)/023)

### `feedback`

```mermaid
flowchart TD
    A["제목·본문 입력"] --> B{"last 지정"}
    B -->|예| C["기록된 명령과 오류 읽기"]
    B -->|아니오| D["본문 조합"]
    C --> D
    D --> E["제목·라벨·본문 보완"]
    E --> F["환경정보와 함께 본문 구성"]
    F --> G{"dry-run"}
    G -->|예| H["예정 본문 출력"]
    G -->|아니오| I{"대화형 확인 필요"}
    I -->|예| J["미리보기와 확인"]
    I -->|아니오| K["gh 설치 확인"]
    J -->|승인| K
    J -->|거절| L["취소 출력"]
    K --> M["gh issue create"]
    M --> N["등록 결과 출력"]
```

- `--last`인데 기록이 없거나 제목·본문이 비면 종료 코드 3으로 끝난다.
- 제목을 옵션으로 주지 않은 대화형 경로만 등록 전 미리보기와 기본값 예인 확인을 거친다.
- `dry-run`은 `gh` 설치 여부를 검사하지 않는다. `gh issue create`가 실패하면 종료 코드 3으로 끝나며 임시 본문 파일은 항상 지운다.

## 파이프라인 활용

### 구조화 출력 파이프라인

```mermaid
flowchart TD
    A["조회 명령 입력"] --> B["설정·대상·옵션 검증"]
    B --> C["Dooray API 호출"]
    C --> D{"출력 형식"}
    D -->|json| E["JSON을 표준 출력"]
    D -->|quiet| F["ID를 표준 출력"]
    D -->|기본| G["사람용 표를 표준 출력"]
    E & F --> H["다음 프로세스의 표준 입력"]
```

- 경고와 오류는 표준 오류로 보내 구조화된 표준 출력을 섞지 않는다.
- 일부 조회 명령은 JSON에서 이름 보강이나 순서 뒤집기를 하지 않고 API 원본을 유지한다.

## 첨부파일 흐름

### `post file list`

```mermaid
flowchart TD
    A["업무 대상 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> C["GET posts/{postId}/files"]
    C --> D["목록 출력"]
```

- 목록은 업무 단위 첨부 API 응답을 출력한다.

### `post file upload`

```mermaid
flowchart TD
    A["업무와 파일 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> C["POST posts/{postId}/files"]
    C -->|307| D["리다이렉트 URL에 다시 POST"]
    C -->|성공| E["업로드 결과 출력"]
    D --> E
```

- 리다이렉트 위치 헤더가 없거나 파일 서버가 실패하면 종료 코드 1로 끝난다.

### `post file download`와 `download-all`

```mermaid
flowchart TD
    A["다운로드 입력"] --> B["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    B --> C{"단일 또는 전체"}
    C -->|단일| D["파일 ID로 다운로드"]
    C -->|전체| E["GET posts/{postId}/files"]
    E --> F{"인라인 포함"}
    F -->|예| G["업무 GET 후 본문 참조 합치기"]
    F -->|아니오| H["첨부 목록만 사용"]
    G & H --> I["각 파일 다운로드"]
    D & I --> J["안전한 이름으로 저장"]
    J --> K["저장 결과 출력"]
```

- 전체 다운로드는 기본으로 본문 `/files/{id}` 참조도 합친다. `--no-inline`이면 업무 상세를 조회하지 않는다.
- 같은 ID는 한 번만 받는다. 일부 파일이 실패하면 나머지를 계속 받은 뒤 종료 코드 1로 끝난다.

### `post file delete`

```mermaid
flowchart TD
    A["삭제 입력"] --> B["공통 삭제 확인"]
    B --> C["업무 해석<br/>ID·URL: GET project/v1/posts/{postId}"]
    C --> D["DELETE posts/{postId}/files/{fileId}"]
    D --> E["삭제 결과 출력"]
```

- 확인을 거절하면 업무 해석이나 API 호출 없이 성공으로 끝난다.

## 삭제 확인 공통 흐름 ([ADR-036](adr/036-delete-confirmation-policy.md))

### 삭제 명령의 사전 확인

```mermaid
flowchart TD
    A["삭제 명령 입력"] --> B{"yes 지정"}
    B -->|예| C["명령별 대상 해석"]
    B -->|아니오| D{"TTY 환경"}
    D -->|아니오| E["종료 코드 3"]
    D -->|예| F["기본값 아니오로 확인"]
    F -->|거절| G["취소 출력 후 성공 종료"]
    F -->|승인| C
    C --> H["명령별 DELETE 또는 선행 수정"]
    H --> I["명령별 결과 출력"]
```

- 위키 페이지·위키 파일·위키 댓글·업무 파일·업무 댓글·댓글 파일 삭제가 같은 확인 함수를 쓴다.
- 확인은 설정 읽기, 대상 해석, API 호출보다 먼저 실행한다.

## 메일 흐름

### `mail list`

```mermaid
flowchart TD
    A["목록 조건 입력"] --> B["메일 설정 검증"]
    B --> C["IMAP 연결과 INBOX 잠금"]
    C --> D{"조회 조건"}
    D -->|unread| E["안 읽은 UID 검색"]
    D -->|search| F["제목으로 UID 검색"]
    D -->|기본| G["전체 UID 검색"]
    E & F & G --> H["최근 UID의 envelope·flags 조회"]
    H --> I["날짜 내림차순 정렬"]
    I --> J["잠금 해제와 연결 종료"]
    J --> K["목록 출력"]
```

- 설정이 없으면 종료 코드 4, 인증이 실패하면 종료 코드 2, IMAP 통신이 실패하면 종료 코드 1로 끝난다.
- 사서함 잠금은 성공과 실패 경로에서 모두 해제하고 연결을 닫는다.

### `mail get`

```mermaid
flowchart TD
    A["메일 대상 입력"] --> B{"입력 형태"}
    B -->|32비트 이하 숫자| C["UID 바로 사용"]
    B -->|메일 ID·URL| D["ID에서 시각과 폴더 해석"]
    D --> E["앞뒤 하루 UID 검색"]
    E --> F["후보 envelope를 500개씩 조회"]
    F --> G["같은 초와 다음 초 후보 선별"]
    G -->|정확히 하나| C
    C --> H["IMAP에서 본문 조회"]
    H --> I["메일 상세 출력"]
    H --> J["첨부 목록 파싱"]
    J -->|첨부 있음| I
```

- 첨부가 있으면 평문 출력의 본문 앞에 순번과 파일 이름과 크기를 더하고, 인라인 첨부는 줄 끝에 `[인라인]` 을 붙인다. `--json` 은 `attachments` 배열을 항상 주고, 첨부가 없으면 빈 배열이다 ([ADR-071](adr/071-mail-attachment-download.md)).

- 웹 주소는 `inbox`, `sent`, `draft`, `archive`, `spam`, `trash` 폴더만 받는다. 주소가 아니거나 폴더가 없으면 `INBOX`를 쓴다.
- 메일 ID 검색 후보 상한은 2000개다. 후보 envelope는 500개씩 가져온다.
- 도착 시각이 빠졌거나, 같은 시각 후보가 여러 개거나, 조회 범위 경계 뒤에 후보가 더 있을 수 있으면 UID를 고르지 않고 종료 코드 1로 끝난다.

### `mail attachment`

```mermaid
flowchart TD
    A["메일 대상 입력"] --> B["mail get 과 같은 방식으로 UID 해석"]
    B --> C["IMAP에서 원문 조회 후 첨부 파싱"]
    C --> D{"첨부 있음"}
    D -->|없음, --id 없음| E["첨부파일이 없습니다 출력, 종료 코드 0"]
    D -->|없음, --id 있음| G
    D -->|있음| F{"--id 순번이 모두 있음"}
    F -->|없는 순번| G["파일을 쓰지 않고 종료 코드 3"]
    F -->|예| H["저장 이름 정하기"]
    H --> I{"저장 자리에 같은 이름 파일"}
    I -->|없음| J["파일 쓰기"]
    I -->|있음, --force 없음| K["그 첨부를 실패로 기록"]
    I -->|있음, --force| J
    J --> L["다음 첨부"]
    K --> L
    L --> M["결과 출력"]
    M -->|실패 있음| N["종료 코드 1"]
```

- 대상 메일의 제목과 UID 를 stderr 에 한 줄로 알린다. 확인은 묻지 않는다 ([ADR-071](adr/071-mail-attachment-download.md)). `--json` 과 `--quiet` 에서도 stderr 로 알리므로 stdout 파싱에는 영향이 없다.
- `--id` 는 1 이상의 정수여야 한다. 아니면 설정을 읽기 전에 종료 코드 3 으로 끝난다. 같은 순번을 여러 번 주면 하나로 합치고 순번 오름차순으로 저장한다. 첨부가 없는 메일에 `--id` 를 주면 없는 순번으로 본다.
- 저장 디렉터리는 `-o, --output` 이고 기본은 현재 디렉터리다. 없으면 만든다.
- 저장 이름은 NFC 정규화와 `basename` 과 제어 문자 제거를 거친다. 쓸 수 없거나 255바이트를 넘으면 `attachment-<순번>` 이다.
- 한 메일 안에서 이름이 겹치면 두 번째부터 `<이름>-<순번><확장자>` 로 저장해, `--force` 가 같은 메일의 첨부끼리 덮어쓰지 않게 한다. 이름이 같은지는 NFC 정규화 뒤 대소문자를 가리지 않고 본다 (macOS 기본 파일 시스템에서 `A.crt` 와 `a.crt` 는 같은 파일이다). 바꾼 이름도 겹치면 `<이름>-<순번>-<n><확장자>` 로 n 을 2부터 올린다.
- 파일 쓰기는 `--force` 가 없으면 존재하면 실패하는 방식(`wx`)으로 연다. 존재 확인과 쓰기 사이에 끼어드는 파일을 덮어쓰지 않기 위해서다.
- 결과는 `--json` 이면 `{count, succeeded, failed}`, `--quiet` 이면 저장한 경로만, 그 밖에는 `✓ <이름>` 줄과 완료 수를 낸다 ([ADR-031](adr/031-file-json-output-schema.md)). `failed` 의 `fileId` 에는 순번을 문자열로 넣는다.
- 한 첨부가 실패해도 나머지는 계속 저장한다. 실패가 하나라도 있으면 종료 코드 1이다.
- 설정이 없으면 종료 코드 4, 인증이 실패하면 종료 코드 2, IMAP 통신이 실패하면 종료 코드 1이다.

### `mail send`

```mermaid
flowchart TD
    A["수신자·제목·본문 입력"] --> B["메일 설정 검증"]
    B --> C["본문 파일 또는 본문 읽기"]
    C --> D["빈 본문 검증"]
    D --> E["SMTP 보안 연결"]
    E --> F["메일 전송"]
    F --> S["보낸메일함에 원문 저장"]
    S --> G["전송 결과 출력"]
```

- 본문 파일을 주면 인자 본문보다 우선한다. 본문이 비면 종료 코드 3으로 끝난다.
- `--attach <paths...>` 로 파일을 붙인다. 발송 전에 모든 경로가 존재하는 일반 파일인지 확인하고, 하나라도 아니면 아무것도 보내지 않고 종료 코드 3으로 끝난다. 첨부 이름은 경로의 마지막 이름이다 ([ADR-076](adr/076-mail-send-attach.md)).
- `--json` 출력에 보낸 첨부의 파일 이름 목록 `attachments` 가 든다.
- 발송 뒤 같은 원문을 IMAP `\Sent` 메일함에 `\Seen` 으로 넣는다. 저장이 실패하거나 `\Sent` 가 없으면 재발송 없이 stderr 로 경고하고 종료 코드 0 으로 끝난다. `--no-save-sent` 면 IMAP 을 열지 않는다. `--json` 에 `savedToSent` 와 실패 이유 `saveSentError` 가 든다 ([ADR-077](adr/077-mail-save-sent.md)).
- 설정 누락, 인증 실패, SMTP 통신 실패의 종료 코드는 각각 4, 2, 1이다.

### `mail reply`

```mermaid
flowchart TD
    A["답장 대상과 본문 입력"] --> B{"yes 또는 TTY"}
    B -->|둘 다 아님| C["종료 코드 3"]
    B -->|가능| D["메일 설정과 본문 검증"]
    D --> E["get 흐름으로 원본 조회"]
    E --> F["수신자·제목·시각·UID 미리보기"]
    F --> G{"확인 필요"}
    G -->|거절| H["취소 출력"]
    G -->|승인·yes| I["SMTP로 답장 전송"]
    I --> S["보낸메일함에 원문 저장"]
    S --> J["전송 결과 출력"]
```

- 비대화형 환경에서 `--yes`가 없으면 설정이나 IMAP을 읽기 전에 종료 코드 3으로 끝난다.
- 확인의 기본값은 아니오다. 답장 제목에는 `Re:`를 붙이고 원본 메시지 ID를 `In-Reply-To`와 `References`에 넣는다.
- 본문 파일은 인자 본문보다 우선하며, 빈 본문은 종료 코드 3으로 끝난다.
- `--attach <paths...>` 는 `mail send` 와 같은 검사를 원본 조회 전에 한다. 확인 화면에 첨부 이름과 크기를 함께 보이고, `--yes` 이면 같은 내용을 stderr 로 알린다. 표시할 때 제어 문자를 정리한다.
- 보낸메일함 저장과 `--no-save-sent`, `--json` 필드는 `mail send` 와 같다 ([ADR-077](adr/077-mail-save-sent.md)).

### `mail logout`

```mermaid
flowchart TD
    A["logout 입력"] --> B{"yes 지정"}
    B -->|아니오| C{"TTY 환경"}
    C -->|아니오| D["종료 코드 3"]
    C -->|예| E["기본값 아니오로 확인"]
    B -->|예| F["메일 설정 읽기"]
    E -->|승인| F
    E -->|거절| G["취소 출력"]
    F --> H{"인증정보 존재"}
    H -->|예| I["IMAP 사용자명·비밀번호 제거"]
    H -->|아니오| J["제거할 정보 없음 출력"]
    I --> K["완료 출력"]
```

- 로그아웃은 IMAP 사용자명과 비밀번호만 제거하며 API 설정은 유지한다.
