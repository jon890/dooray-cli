# Phase 02. 명령과 웹 경로 문서

**Execution profile**: standard

## 목표

사람별 공유 명령의 사용법과 실측한 웹 경로를 문서에 남긴다.

**범위 외**: 코드 변경.

## 컨텍스트

**요구사항**: REQ6

**근거 문서**: `docs/features/drive-share/spec.md`, `docs/features/drive-share/design.md`

## 작업 항목

### 1. `docs/api/web-endpoints/drive.md`

공유 조회(파일 조회의 `users`, `me.permissions`, `references.organizationMemberMap`), 공유 저장 PUT, 드라이브 멤버 조회를 표에 더한다. PUT 줄의 실측 여부와 날짜는 실제 계정 실행 뒤에 적는다. 실제 ID 와 이름은 적지 않는다.

### 2. `skills/dooray-cli/references/drive.md`, `skills/dooray-cli/SKILL.md`, `docs/guide/drive.md`, `docs/guide/setup.md`, `CLAUDE.md`

`drive share add|remove|list` 의 꼴, 옵션, 웹 전용과 세션 쿠키, 종료 코드를 더한다. SKILL.md 의 드라이브 명령 표와 웹 전용 명령 안내, setup.md 의 API 키 방식 웹 전용 명령 설명, CLAUDE.md "출력" 의 `--json` 웹 모양 예외에 `drive share` 를 더한다.

**테스트 예외**: 문서만 바꾼다.

## 검증

```bash
node scripts/check-pii.mjs
node scripts/check-public-refs.mjs
node scripts/check-doc-paths.mjs --strict
```

## 변경 파일

| 파일 | 변경 |
|---|---|
| `docs/api/web-endpoints/drive.md` | 수정 |
| `skills/dooray-cli/references/drive.md` | 수정 |
| `docs/guide/drive.md` | 수정 |
| `docs/guide/setup.md` | 수정 |
| `skills/dooray-cli/SKILL.md` | 수정 |
| `CLAUDE.md` | 수정 |
| `docs/code-architecture.md` | 수정 (출력 원칙의 웹 모양 예외) |
| `docs/features/drive-share/design.md` | 수정 (쓰기 실측 생략 결정) |
| `docs/features/drive-share/tasks/drive-share-member/verification-plan.md` | 수정 |
