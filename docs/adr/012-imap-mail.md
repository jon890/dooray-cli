## ADR-012: IMAP 메일 연동

**결정**: Dooray IMAP 서버(imap.dooray.com)를 통해 메일 조회 기능 추가

**이유**:

- Dooray는 공식 메일 API를 제공하지 않으나 IMAP/SMTP를 지원
- 주간 업무 알림, 일정 알림 등 메일을 CLI에서 확인하여 생산성 향상
- `imapflow` (IMAP)와 `mailparser` (파싱) 조합으로 구현

**현재 규칙의 원본**: 서버 특성은 `src/api/mail/imap.ts` 머리 주석, 접속 기본값은 `src/config/types.ts` 의 `DEFAULTS`.

**트레이드오프**: imapflow와 mailparser 의존성 추가 → tsup에서 external 처리 필요 (번들 미포함, node_modules에서 로드)
