# dooray-cli plan 오버레이

## 도메인: CLI (TypeScript / Commander.js)

호출 시나리오, 인터페이스, API, 코드 구조 단계가 도메인 변형을 오버레이에 위임한다.
각 단계가 대조할 소유 문서는 아래와 같다.
규약 본문을 여기 옮겨 적지 않는다.
옮기면 갈라진다.

| 단계 | 대조할 곳 |
| --- | --- |
| 호출 시나리오 | `CLAUDE.md` "명령 공통 규약" — 입력 형식, 출력 모드, 에러와 빈 상태 |
| 인터페이스 | `CLAUDE.md` 출력 규약. 표·JSON·quiet 세 포맷터 중 무엇을 고치는지 명시한다 |
| API | `src/api/<영역>/public.ts` 에 재사용할 메서드가 있는지. 새 endpoint 면 `CLAUDE.md` "API 스펙 확인 절차" 를 따르고, API 함정은 그 코드의 머리 주석과 `docs/api/` 에서 찾는다 |
| 코드 구조 | `docs/code-architecture.md` 의 「새 파일을 둘 자리」 와 「의존 방향」. 새 resolver 는 기존 매칭 정책을 따른다 |

### 변경 유형별 docs 영향 표

신규 작업 시 해당 행을 찾아 표시된 모든 docs 를 손댄다. 표시 없으면 미손.

| 변경 유형 | CLAUDE.md | adr/ | code-architecture.md | prd.md | flow.md | data-schema.md | README.md | docs/guide/ | skills/dooray-cli/ (SKILL.md, references/) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 신규 CLI 명령 (소) | — (명령별 스펙은 CLAUDE.md 에 쌓지 않는다) | — | — (디렉터리가 새로 생길 때만) | (대상, 시나리오, 범위가 달라질 때만) | (기능 사이의 순서가 달라질 때만) | (저장 형식의 정의 파일을 더하거나 옮길 때만) | 사용 예 섹션 | 해당 영역 가이드 | SKILL.md 빠른 참조 표와 자동화 시나리오, 해당 references 절 |
| 신규 ADR 동반 변경 | — (ADR 목록은 `docs/adr/INDEX.md` 가 소유) | ADR 본문 | — (계층이나 의존 방향이 바뀔 때만) | (대상, 시나리오, 범위가 달라질 때만) | (기능 사이의 순서가 달라질 때만) | (형식을 바꾸는 규칙이 달라질 때만) | 사용 예 (해당 명령) | (사용자 facing 시) 해당 영역 가이드 | 시나리오 (해당 명령), 해당 references 절 |
| 캐시 schema / TTL 변경 | 캐시 규약 행 | — (남길 조건을 채우는 선택일 때만) | — | — | — | (정의 파일이나 변경 규칙이 달라질 때만. 필드와 TTL 은 `src/cache/types.ts` 주석) | — | — | references/common.md 의 캐시 무효 조건 (해당 시) |
| 새 API 호출 패턴 (재시도/redirect 등) | — | — (남길 조건을 채우는 선택일 때만. 규칙은 코드 머리 주석) | 「의존 방향」 (계층이 바뀔 때만) | — | — | — | — | — | references/common.md 의 에러 표 (종료 코드가 바뀔 때만) |
| 기존 resolver 입력 형식 확대 | 공통 규약의 resolver 줄 (규약이 바뀔 때만) | — | — | — | — | — | 사용 예 | 해당 영역 가이드 | SKILL.md 빠른 참조 표, 해당 references 절 |
| 의존성 추가 / 빌드 설정 | 빌드 명령 (해당 시) | ADR 작성 전 점검 후 ADR | — | — | — | — | — | — | — |
| 신규 스킬 추가 (`skills/<name>/`) | — | — (남길 조건을 채우는 배포 구조 선택일 때만) | — (src 레이어 무변경 시) | (범위가 늘 때) | — | 저장 형식 목차에 정의 파일 행 | 내려받아 쓰는 방법 | 해당 스킬 가이드 (있을 때) | — |

### 공개 문서 내부 참조 제거

규칙과 검사는 `scripts/check-public-refs.mjs` 가 소유한다.
plan 에서는 README 와 `skills/` 를 손대는 phase 마다 그 스크립트를 통과시킨다.

## 검증

- **task 검사기**: `plan` 스킬의 `verify_task.ts` 하나만 쓴다.
  저장소는 별도 plan 검사기를 두지 않고 CI 도 plan 을 검사하지 않는다.
  plan 작성 규칙은 `plan` 워크플로의 성질이라, 저장소가 사본을 두면 스킬이 규칙을 고칠 때마다 뒤처진다.
  검사기가 둘이던 때에는 통과 조건이 서로 어긋났다.
- **반복 함정 목록**: task 제출 전 self-check 의 대상은 `docs/pitfalls/` 다. 어느 카테고리를 볼지는 그 안의 `INDEX.md` 라우터가 정한다.
- **docs-verifier 흡수 원칙**: docs-verifier 의 반복 지적은 별도 회고 docs 를 신설하지 않는다.
  위 "변경 유형별 docs 영향 표"에 행 추가나 보강으로 흡수한다.
