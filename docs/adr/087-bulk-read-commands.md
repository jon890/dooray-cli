## ADR-087: 내가 보낸 메시지와 프로젝트 횡단 업무 목록은 읽기만 하고 호출량을 상한으로 자른다

- **status**: `accepted`
- **decision-type**: `behavior`
- **areas**: `post`, `messenger`
- **현재 규칙의 원본**: `src/utils/bulk-budget.ts`, `src/utils/retry-delay.ts`, `src/api/rate-limit-retry.ts`, `src/commands/messenger/my-messages.ts`, `src/commands/post/all-projects.ts`
- **결정**: `messenger my-messages` 와 `post list --all-projects` 는 GET 만 부른다. 프로젝트 횡단 업무 목록은 프로젝트마다 `GET /project/v1/projects/{project-id}/posts` 를 부른다. 호출은 기본 간격 250ms, 동시 1개(최대 3), 실행당 상한(메시지 40, 업무 80)을 지난다. 이 구간에서는 ky 재시도를 끄고, HTTP 한 번이 상한 한 번이다. 429 는 Retry-After 가 있으면 그 시간(최대 15초)을, 없으면 지수 백오프(최대 8초)와 지터로 최대 2번 더 시도한다. 상한에 닿으면 모은 결과만 내고 종료 코드 6으로 끝낸다. 요청한 페이지가 `totalCount` 밖이면 빈 목록은 호출 한도가 아니라 그 페이지의 끝으로 본다. 프로젝트 목록의 뒤 페이지가 비었는데 `totalCount` 가 그 페이지를 포함하면 일부만 캐시하지 않고 멈춘다. 웹 방식은 그때 모아 둔 프로젝트 코드를 업무 변환에 넣어, 목록 응답에 코드가 없어도 프로젝트 단건을 다시 받지 않는다.
- **맥락**: 한 사람이 보낸 메시지와 담당 업무를 대화방·프로젝트마다 손으로 조회하면 호출이 버스트를 한 번에 쓴다. [ADR-039](039-rate-limit-token-bucket.md) 의 버킷은 프로세스 안 모든 요청에 적용되지만 다른 프로세스와 토큰을 나누지 못한다. 빈 결과로 한도가 숨는 경우도 있어([ADR-037](037-bulk-post-collection-pitfalls.md)) 상한이 필요하다.

공식 문서(Dooray API 가이드, 요청 제한 절)는 토큰 버킷이라고 적는다. 응답 헤더는 `X-RateLimit-Remaining`, `X-RateLimit-Requested-Tokens`, `X-RateLimit-Burst-Capacity`, `X-RateLimit-Replenish-Rate` 이고, 토큰은 1초마다 보충량만큼 채워지며 버스트를 넘지 않는다. 숫자는 예고 없이 바뀔 수 있으니 헤더를 쓰라고 한다. 토큰이 없으면 HTTP 429 이고, 잠시 뒤 다시 요청하라고만 한다. Retry-After 와 기본 버스트·보충량의 숫자는 그 절에 없다. 이 환경에서는 그 페이지가 React 라 본문을 열지 못했고, 같은 가이드를 옮긴 공개 문서와 [ADR-039](039-rate-limit-token-bucket.md) 의 실측(버스트 20, 초당 5)을 함께 봤다. 기본 간격 250ms 는 그 실측 보충량보다 느린 초당 4회다. 헤더가 다른 값을 주면 버킷이 그 값을 따른다.

공식 목록에 프로젝트를 가로지르는 업무 목록은 없다. `GET /project/v1/posts/{post-id}` 는 한 건이다. 목록은 `GET /project/v1/projects/{project-id}/posts` 이고 `size` 최댓값은 100이다. `toMemberIds`·`fromMemberIds`·`ccMemberIds` 와 `postWorkflowClasses`(backlog, registered, working, closed)는 그 프로젝트 요청에 실어, 업무 전체를 받은 뒤 거르지 않는다. `GET /project/v1/projects` 는 `member=me` 이고 type 을 생략하면 public 이다. 개인 프로젝트는 `type=private` 다. 둘 다 기존 캐시를 쓴다.

대화방 목록은 한 번이고 로그는 방마다 한 번이다. 방마다 최근 1000건이 상한이고 그 이전은 이어 받지 않는다([ADR-061](061-messenger-logs-read.md)). `--since` 는 목록의 `updatedAt` 과, 받아 온 로그의 `sentAt` 에만 적용된다. 그 이전은 가져올 수 없다. `sender.type` 이 member 가 아니거나 내 organizationMemberId 가 아니면 뺀다. 봇과 웹훅이 여기에 들어간다. 내 id 는 `ensureMe` 캐시다.

기본 호출 수:

- `my-messages`: 대화방 목록 1 + 로그 5. 내 정보 캐시가 없으면 +1. 합계 6 또는 7.
- `post list --all-projects`: 캐시가 따뜻하면 프로젝트 수(프로젝트마다 1페이지 20건). 캐시가 없으면 공용 목록 페이지, 개인 목록 페이지, 내 정보가 더해진다. `--all` 은 프로젝트마다 100건씩 이어 받아 상한에서 멈출 수 있다.

- **대안 기각**:
  - **활동 피드(`GET /common/v1/streams`)로 담당 업무를 대신하기** — 목록 필터와 정렬이 없고 피드에 없는 업무가 빠진다.
  - **동시 호출만 낮추고 간격을 두지 않기** — [ADR-039](039-rate-limit-token-bucket.md) 가 이미 기각한 이유와 같다.
  - **상한에 닿아도 종료 코드 0** — 잘린 결과를 전체로 읽는다.
- **결과**:
  - 얻는 것: 최근 대화방의 내 메시지와, 속한 프로젝트의 업무를 한 번에 읽는다. 기본값은 실측 보충량보다 느리다.
  - 감당할 것: 프로젝트 수만큼 호출한다. 그룹에만 배정된 업무는 `toMemberIds` 가 놓친다([ADR-037](037-bulk-post-collection-pitfalls.md)). 로그의 날짜 필터는 최근 N건 안에서만 된다. 이름 멤버 필터는 프로젝트마다 달라 횡단 조회에서 받지 않는다.
- **확인 방법**: `src/utils/bulk-budget.test.ts`, `src/utils/retry-delay.test.ts`, `src/commands/messenger/my-messages.test.ts`, `src/commands/messenger/my-messages.http.test.ts`, `src/commands/post/list.test.ts`, `src/commands/post/list-all-projects.http.test.ts`, `src/api/client.test.ts`
