## ADR-020: 단위 테스트 러너로 vitest 를 쓴다

**결정**: 단위 테스트 러너로 vitest 를 쓴다. post 명령 입력을 통합하면서(Issue #16) 첫 테스트 인프라로 들였다.

**맥락**: 분기 규칙이 7 가지라 단위 테스트로 회귀 방지 필수.

**대안 기각**:

- `node:test` 빌트인 — mocking·watch·확장성에서 vitest 우위

**현재 규칙의 원본**: post 입력의 분류 규칙은 `src/resolvers/post-input.ts` 의 주석.
