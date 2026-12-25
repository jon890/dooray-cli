## ADR-069: macOS 에서는 `apiKey` 와 `imapPassword` 를 로그인 키체인에 둔다

**결정**: macOS 에서 `apiKey` 와 `imapPassword` 를 `~/.dooray/config.json` 이 아니라 로그인 키체인에 저장한다.
service 는 `dooray-cli`, account 는 필드 이름(`apiKey`, `imapPassword`)이다.
config 경로가 계정 홈의 기본 경로가 아니면 account 에 경로 해시를 붙인다(규칙은 `src/config/secret-store.ts` 의 `keychainAccount` 주석).
옵트인 설정 없이 기본으로 쓴다. macOS 가 아닌 OS 는 지금처럼 config.json 에 0600 평문으로 저장한다.

**대체된 부분**: 비밀 필드에 웹 로그인 세션 쿠키(`sessionCookie`)가 더해졌다([ADR-081](081-web-session-auth.md)). 저장 위치와 읽기·쓰기 규칙은 다른 비밀 필드와 같다. 필드 목록의 원본은 `src/config/secret-store.ts` 의 `SECRET_FIELDS` 다.

**대체된 부분**: `dooray-persona` 스크립트는 키체인을 직접 읽지 않고 `dooray ... --json` 명령을 실행한다(2026-11-14).
아래에서 스크립트가 키체인을 읽는다고 적은 부분은 이 변경 전의 기록이다. 근거는 [웹 로그인 세션 인증 스펙](../features/web-session-auth/spec.md) DECISION11 이다.

- 비밀 저장소는 `src/config/secret-store.ts` 의 `SecretStore` 인터페이스(`get`·`set`·`delete`) 뒤에 둔다.
  `getSecretStore(configPath)` 가 macOS 에서 키체인 구현을, 그 밖에서 `null` 을 돌려준다.
  Linux·Windows 백엔드는 이 인터페이스를 구현해 붙인다.
- 호출부는 바꾸지 않는다. `src/config/store.ts` 의 `getConfig`·`saveConfig`·`setConfigValue`·`clearMailCredentials` 가
  저장 위치를 감춘다.
- 키체인은 네이티브 모듈 없이 `/usr/bin/security` 를 절대경로로, shell 없이 띄워 다룬다.

**[ADR-007](007-config-file-only.md) 과의 관계**: [ADR-007](007-config-file-only.md) 의 「환경변수로 받지 않는다」 는 그대로다.
이번 결정은 저장 위치만 넓힌다. 값을 넣는 경로는 여전히 `dooray setup` 과 `dooray config set` 이고,
`config set <key> -` 의 stdin 경로도 그대로 쓴다.

**맥락**: config.json 은 0600 으로 저장하지만(`docs/pitfalls/code-review/sensitive-file-mode-missing.md`)
같은 사용자 권한으로 도는 모든 프로세스가 읽을 수 있다. 백업, dotfiles 동기화, 실수로 붙여 넣는 설정 덤프에도 평문 토큰이 따라간다.
키체인에 두면 config.json 과 그 사본에 평문이 남지 않고, 키체인이 잠겨 있는 동안에는 읽히지 않는다.
같은 사용자의 프로세스에 대한 보호는 늘지 않는다. 항목을 만든 `/usr/bin/security` 를 띄우면 확인 창 없이 읽힌다(`src/config/secret-store.ts` 머리 주석의 실측).
이 CLI 와 `dooray-persona` 스크립트도 그 경로로 읽는다.

**현재 규칙의 원본**: 키체인 실측, account 규칙, 저장할 수 있는 문자는 `src/config/secret-store.ts`, 저장·이전·되돌리기는 `src/config/store-secrets.ts`, 읽기 우선순위와 읽기 실패는 `src/config/store-read.ts` 의 주석.

**대안 기각**:

- **keytar, @napi-rs/keyring 같은 네이티브 모듈** — tsup 단일 CJS 번들에 네이티브 바이너리를 넣을 수 없다.
  플랫폼별 prebuild 를 따로 배포해야 하고 설치 실패 경로가 생긴다.
- **옵트인 설정으로 켜기** — 켜지 않은 사용자는 그대로 평문이다. 보안 기본값을 사용자가 찾아 켜야 하는 형태가 된다.
- **키체인 값을 파일 값보다 앞세우기** — 처음 구현이 이랬다. 다운그레이드한 구버전 CLI 가 파일에 새 토큰을 써도
  키체인의 낡은 토큰이 이긴다. 키체인 쓰기 뒤 파일 쓰기가 실패하면 파일은 옛 값인데 키체인 새 값이 읽혀 「저장 실패」 가 반쯤 반영된다.
  파일에 값이 있어도 매번 `security` 를 띄운다.
- **모든 저장에서 비밀 필드를 다시 쓰기** — 바뀌지 않은 값마다 `security` 를 띄우고, 그만큼 되돌릴 대상도 늘어난다.
- **파일의 비ASCII 구버전 값도 거절** — 그 필드와 무관한 저장까지 막혀 설정을 고칠 수 없다.
- **별도 `config migrate` 명령** — 사용자가 알아야 실행한다. 저장 시점 이동이면 다음 `config set` 이나 `setup` 에 저절로 옮겨진다.
- **읽을 때 옮기기** — `post list` 같은 조회 명령이 설정 파일을 고치게 된다. 읽기 명령의 부작용은 두지 않는다.
- **비 macOS 에도 ASCII 검사** — 지금 평문 저장에 제약이 없고, 그 OS 의 백엔드가 생길 때 그 백엔드의 제약에 맞춰 정한다.

**결과**:

- 얻는 것: macOS 에서 config.json 과 그 백업·동기화 사본, 설정 덤프에 토큰과 메일 비밀번호가 나오지 않는다.
  키체인이 잠긴 세션에서는 비밀값을 읽을 수 없다. 같은 사용자의 프로세스는 `security` 로 여전히 읽을 수 있다.
- 감당할 것: 파일에 비밀값이 없는 명령마다 읽기용 `security` 를 최대 두 번 띄운다.
  키체인으로 옮긴 뒤 이전 버전 CLI 로 돌아가면 config.json 에 `apiKey` 가 없어 손상으로 판정된다. 그때는 `dooray setup` 을 다시 한다.
  비ASCII 비밀값은 macOS 에서 새로 저장할 수 없다. 구버전이 남긴 비ASCII 값은 config.json 에 평문으로 남는다.
  되돌리기가 실패하면 키체인 일부가 새 값으로 남을 수 있다. 메시지에는 실제로 되돌리지 못한 필드만 나열한다.
  `HOME` 을 바꿔 쓰는 config 는 기본 경로와 다른 account 를 쓰므로, 같은 config 를 다른 `HOME` 경로로 가리키면 키체인 값을 찾지 못한다.

**알려진 제약**:

- **SSH 같은 원격·비대화형 세션에서 로그인 키체인이 잠겨 있으면, 키체인으로 옮긴 뒤 모든 명령이 실패한다.**
  `apiKey` 를 키체인에서 읽어야 하기 때문이다. 복구 경로인 `config set` 과 `setup` 도 저장 전에 현재 키체인 값을 읽으므로 같이 막힌다.
  해결은 `security unlock-keychain` 으로 잠금을 풀거나, 키체인 접근 앱에서 `dooray-cli` 항목을 지우고 `dooray setup` 을 다시 하는 것이다.
  아직 옮기지 않은 사용자도 잠긴 세션에서는 저장이 실패한다. 조회 명령은 파일 값을 쓰므로 그대로 되지만,
  저장은 곧 옮기기라 키체인을 읽고 써야 한다. 업데이트 전에는 되던 `config set` 이 이 경우에만 실패한다.
  예외로, 아직 옮기지 않았고 `imapPassword` 가 파일에 없는 사용자는 조회 명령도 실패할 수 있다.
  파일에 없는 필드는 키체인에서 찾는데, 잠긴 세션에서 그 조회가 「항목 없음」(종료 코드 44)이 아닌 코드로 끝나면 읽기 실패로 보기 때문이다.
  잠긴 세션에서 실제로 어느 코드가 나오는지는 실측하지 않았다(Issue #229). 해당하는 사용자가 적고 `security unlock-keychain` 으로 잠금을 풀면 풀리므로 코드로 막지 않는다.
  키체인 항목을 지우고 `setup` 을 다시 하는 방법은 이 사용자에게 통하지 않는다. 지울 항목이 없을 수 있고, 잠긴 세션에서는 `setup` 의 저장도 실패한다.
  `imapPassword` 의 읽기 실패를 「없음」 으로 바꾸면, 구버전으로 내렸다 올려 키체인에 값이 있는 사용자가 「키체인 잠김」 대신 「메일 미설정」 안내를 받는다.
  아래 후속 과제의 지연 읽기를 하면 메일과 무관한 명령은 `imapPassword` 를 읽지 않으므로 이 예외도 사라진다.
  파일 저장으로 돌아가는 옵트아웃 설정은 두지 않았다. 키체인을 기본으로 쓴다는 결정과 충돌한다. 필요해지면 후속 과제로 다룬다.
- **config.json 하나를 macOS 와 다른 OS 가 동기화해 함께 쓰면 다른 OS 의 토큰이 계속 빠진다.**
  Linux 에서 `setup` 으로 평문 `apiKey` 를 넣어도, 그 파일이 macOS 로 돌아와 비밀과 무관한 저장이 한 번 일어나면 키체인으로 옮겨지며 파일에서 빠진다.
  동기화된 Linux 쪽은 다시 설정 미완료가 된다. 파일의 평문을 남기는 규칙을 두면 저장 시점 마이그레이션이 성립하지 않으므로 코드로 막지 않는다.
  설정 가이드에 config.json 을 동기화 대상에서 빼고 OS 마다 따로 설정하라고 적는다.
- **`dooray-persona` 스킬은 npm 으로 배포되지 않아 CLI 와 함께 갱신되지 않는다.** 예전에 복사해 둔 스크립트는 키체인을 읽지 못하므로,
  CLI 를 올린 뒤 설정을 한 번 저장하면 `apiKey` 를 찾지 못한다. 페르소나 가이드에 스킬 디렉터리를 다시 받으라고 적는다.

**후속 과제**:

- **`getConfig` 가 필요 없는 `imapPassword` 까지 읽는다.** 메일과 무관한 `post list` 도 `imapPassword` 를 키체인에서 읽고,
  그 읽기가 실패하면 `unreadable` 이 되어 명령이 막힌다. 필드를 쓸 때 읽는 지연 읽기가 맞지만,
  메일 클라이언트가 `Config` 를 동기 객체로 받아 쓰는 부분까지 바꿔야 해서 이번 범위에서 뺐다.
- **`src/index.ts` 의 전역 오류 처리가 `trackLastRun` 을 보려고 `getConfig` 를 다시 부른다.** 같은 프로세스 안이라 키체인 값은
  기억에서 나오지만, 앞선 읽기가 실패했으면 키체인을 한 번 더 띄운다. 비밀 필드가 필요 없는 읽기 경로를 따로 두면 없앨 수 있다.
- **저장 때 현재 키체인 값을 읽지 못해도 덮어쓰기로 진행하게 한다.** 지금은 비교와 되돌리기에 쓸 현재 값을 먼저 읽고,
  그 읽기가 실패하면 저장 전체가 실패한다. 덮어쓰기로 진행하려면 읽지 못한 다른 비밀 필드를 「없음」 으로 보고 지우는 일이
  없도록, 필드마다 「값 / 없음 / 읽지 못함」 을 구분하는 상태 모델로 바꿔야 한다.
- **저장 한 번에 config.json 을 여러 번 읽는다.** `setConfigValue` 가 `getConfig` 로 한 번, `writeConfig` 가 이전 상태를 보려고
  한 번 더 읽는다. `config set` 은 캐시 무효화 판정까지 합쳐 더 읽는다. 읽은 결과를 넘겨받게 하면 줄일 수 있다.
- **`security` 실행에 시간 제한이 없다.** GUI 세션에서 키체인 잠금 해제나 접근 확인 창이 떴는데 아무도 응답하지 않으면
  명령이 끝나지 않는다. 에이전트나 예약 작업에서 문제가 된다. 같은 창이 사용자가 암호를 넣는 정상 경로이기도 해서
  몇 초로 끊을지 정하기 어렵고, 멈춤을 재현하려면 실제 로그인 키체인을 잠가야 해서 이번 범위에서 뺐다.
  `dooray-persona` 스크립트의 읽기도 같다.
