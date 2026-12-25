# 저장 형식

## 관리 원칙

형식을 바꾸면 정의한 코드와 읽을 때 검증하는 코드를 같은 PR 에서 고친다.

설정 파일은 이렇게 다룬다.

- 설정 키를 더하면 `config set` 처리와 읽기 검증을 함께 더한다.
- 비밀값을 담는 필드는 [비밀 필드 목록](../src/config/secret-store.ts)에 더한다. 저장, 삭제, 실패했을 때 되돌리는 규칙은 [저장 코드](../src/config/store-secrets.ts)에, 읽기 우선순위는 [읽기 코드](../src/config/store-read.ts)에 있다.
- 설정 파일을 옮기는 별도 명령은 두지 않는다. 비밀값은 설정을 저장할 때 옮기고, 읽기만으로는 파일을 고치지 않는다([ADR-069](adr/069-macos-keychain-secret-store.md)).

캐시는 이렇게 다룬다.

- 종류가 다른 값은 다른 파일에 담고, 프로젝트마다 다른 목록은 프로젝트별 파일로 나눈다([캐시 저장소](../src/cache/store.ts) 의 `CACHE_DIR` 주석).
- 캐시되는 대상을 바꾸는 호출은 `src/services/` 를 거쳐 그 캐시 파일을 지운다([ADR-042](adr/042-cache-invalidation-on-mutation.md)).
- 계정이나 접속 환경이 바뀌면 캐시 전체를 지운다. 새 설정 키가 여기에 해당하면 [판정 코드](../src/services/config.ts)에 더한다.

## 저장 형식 목차

필드의 뜻, TTL 의 근거, 주의할 점은 아래 파일의 주석에 있다.

| 담는 것 | 정의 |
| --- | --- |
| 설정 파일의 필드, 기본값, API 주소 선택지 | [src/config/types.ts](../src/config/types.ts) |
| 설정 파일의 경로와 읽기, 쓰기 | [src/config/store-file.ts](../src/config/store-file.ts) |
| 비밀 필드의 목록과 키체인 항목 이름 | [src/config/secret-store.ts](../src/config/secret-store.ts) |
| 캐시 파일에 담는 값과 TTL | [src/cache/types.ts](../src/cache/types.ts) |
| 캐시 파일의 경로와 쓰기, 삭제 | [src/cache/store.ts](../src/cache/store.ts) |
| 직전 실행 기록 | [src/cache/last-run.ts](../src/cache/last-run.ts) |
| 스킬 매니페스트와 콘텐츠 해시 | [src/skill/manifest.ts](../src/skill/manifest.ts) |
| 스킬 저장 디렉터리와 활성 링크의 경로 | [src/skill/paths.ts](../src/skill/paths.ts) |
| 문체 스킬의 설정 파일 | [config.mjs](../skills/dooray-persona/scripts/lib/config.mjs) |
| 문체 스킬의 대상 후보(`candidates.json`) | [discover-targets.mjs](../skills/dooray-persona/scripts/discover-targets.mjs) |
| 문체 스킬이 모은 원문(`corpus.jsonl`) | [collect.mjs](../skills/dooray-persona/scripts/collect.mjs) |
| 문체 스킬의 분류 결과(`classified.jsonl`) | [classify.mjs](../skills/dooray-persona/scripts/classify.mjs) |
| 문체 스킬의 통계(`stats.json`) | [stats.mjs](../skills/dooray-persona/scripts/lib/stats.mjs) |

<!-- 문서 양식: data-schema -->
