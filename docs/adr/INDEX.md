# Architecture Decision Records

ADR 에는 기술이나 구조를 고른 기록만 남긴다.
실제로 고를 수 있던 다른 안이 있었고, 되돌리려면 코드·데이터·외부 계약을 크게 바꿔야 하며, 여러 기능이 따라야 하고, 코드만 읽어서는 이유를 알 수 없는 결정이다.
각 ADR 은 결정의 무엇·왜·대안 기각만 담는다.

동작 규칙, API 함정과 실측, 제품·운영 정책, 개발 절차는 ADR 에 두지 않는다. 그 코드의 머리 주석, `docs/api/`, `docs/guide/`, 기능 문서, `CLAUDE.md`, `CONTRIBUTING.md` 가 소유한다.

ADR-NNN 내용은 `docs/adr/NNN-*.md` (번호 glob) 또는 아래 목록 링크로 찾는다. 다른 ADR 이 대체한 것은 `docs/adr/superseded/` 에 있고 「대체됨」 에 적는다.

아래 목록이 영역별 라우터다.

---

- [ADR-001](001-typescript-node.md) — TypeScript (Node.js) 선택
- [ADR-002](002-ky-http-client.md) — ky (HTTP 클라이언트)
- [ADR-007](007-config-file-only.md) — config 파일 전용 (env var 폴백 없음)
- [ADR-012](012-imap-mail.md) — IMAP 메일 연동
- [ADR-013](013-smtp-mail.md) — SMTP 메일 발송
- [ADR-020](020-post-input-unification-vitest.md) — 단위 테스트 러너로 vitest 를 쓴다
- [ADR-035](035-managed-skill-lifecycle.md) — Claude Code·Codex 스킬 명시 갱신과 버전·해시별 관리형 저장소
- [ADR-039](039-rate-limit-token-bucket.md) — Dooray 요청 제한을 응답 헤더로 보정하는 클라이언트 토큰 풀
- [ADR-042](042-cache-invalidation-on-mutation.md) — 캐시의 유효성을 깨는 변경은 services 계열이 맡고 그 안에서 캐시를 지운다
- [ADR-048](048-checks-to-mjs.md) — 문서 검사 스크립트를 셸에서 `node:` 빌트인만 쓰는 `.mjs` 로 옮긴다
- [ADR-051](051-json-large-integer-precision.md) — 응답 JSON 의 큰 정수를 `ky` 의 `parseJson` 공통 파서로 문자열 보존 (`direct-send` 의 log-id 손실)
- [ADR-069](069-macos-keychain-secret-store.md) — macOS 에서는 `apiKey`·`imapPassword` 를 네이티브 모듈 없이 `/usr/bin/security` 로 로그인 키체인에 둔다
- [ADR-075](075-api-path-encoding.md) — 공개 구현의 API 경로는 `apiPath` tagged template 으로 만들어 끼운 값을 모두 `encodeURIComponent` 로 인코딩한다. `baseUrl`·쿼리·리터럴은 helper 밖에 두고, 인벤토리 스크립트가 `apiPath` 태그를 읽는다 (Issue #240)
- [ADR-081](081-web-session-auth.md) — 인증 방식을 `api-key` 와 `web` 둘로 두고, 웹 방식은 비공식 웹 API 를 쓰기까지 허용한다
- [ADR-082](082-code-structure.md) — 계층 폴더는 두고 api 안만 영역별(`types.ts`·`public.ts`·`web.ts`)로 나누며, 계층·영역 의존 규칙을 테스트로 막고(지금 위반은 허용 목록), 경로 별칭 `@/…` 을 쓴다. [ADR-014](superseded/014-ts-path-alias-deferred.md)·[ADR-017](superseded/017-api-types-single-file.md) 을 대체한다
- [ADR-086](086-drive-files.md) — `dooray drive` 의 업로드·폴더 만들기·이동은 같은 이름(NFC, 대소문자 무시, 파일과 폴더)을 CLI 가 미리 판정해 기본은 멈추고, `--new-version` 일 때만 기존 파일의 새 버전으로 바꾸며, 삭제는 휴지통이 기본이고 `--permanent` 로 영구 삭제한다 (2026-12-01 서버가 같은 이름 이동을 새 버전으로 합친 실측)

## 대체됨

- [ADR-014](superseded/014-ts-path-alias-deferred.md) — TypeScript Path Alias 보류. [ADR-082](082-code-structure.md) 가 대체
- [ADR-017](superseded/017-api-types-single-file.md) — `api/types.ts` 단일 파일 유지. [ADR-082](082-code-structure.md) 가 대체
- [ADR-018](superseded/018-setup-skill-install.md) — `dooray setup` 에서 Claude Code 스킬 설치. [ADR-035](035-managed-skill-lifecycle.md) 가 대체

## 지운 기록

아래 번호의 기록은 지웠다. 지운 번호는 다시 쓰지 않는다. 당시 본문은 커밋 [`0f9ae7b`](https://github.com/jon890/dooray-cli/blob/0f9ae7b50c95505b98d15b163c02b14b1632fac2/docs/adr) 의 `docs/adr/` 에서 본다(`git show 0f9ae7b:docs/adr/<파일>`). 전체 해시는 `0f9ae7b50c95505b98d15b163c02b14b1632fac2` 다.

004, 005, 006, 008, 010, 015, 016, 019, 021, 022, 023, 024, 025, 026, 027, 028,
029, 030, 031, 032, 033, 034, 036, 037, 038, 040, 041, 043, 044, 045, 046, 047,
049, 050, 052, 053, 054, 055, 056, 057, 058, 059, 060, 061, 062, 063, 064, 065,
066, 067, 068, 070, 071, 072, 074, 076, 077, 078, 079, 080, 083, 084, 085, 087
