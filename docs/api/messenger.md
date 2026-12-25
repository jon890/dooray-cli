# 메신저 공개 API 의 동작

공식 문서에 있는 경로의 뜻밖의 동작과 실측 기록이다. 문서에 없는 경로는 [메신저의 공식 문서에 없는 endpoint](messenger-undocumented.md), 웹 방식은 [messenger 웹 경로 실측](web-endpoints/messenger.md)에 있다.

## 보내기

- 1:1 메시지는 `POST /messenger/v1/channels/direct-send` 에 `{ text, organizationMemberId }` 를 보낸다. 대화방을 먼저 만들지 않아도 된다.
- 대화방 메시지는 `POST /messenger/v1/channels/{channelId}/logs` 에 `{ text }` 를 보낸다.
- 메시지는 API 토큰 주인 이름으로 나간다. Incoming Hook 을 쓰지 않는 것은 봇이나 채널마다 URL 을 발급해야 하고 받는 사람을 지정할 수 없어서다.
- 가입하지 않은 대화방에 보낼 수 있는지, 자기 자신에게 1:1 을 보낼 수 있는지는 확인하지 않았다. 사전 검증 없이 서버 응답을 따른다.

## 대화방 목록

`GET /messenger/v1/channels` 다.

### 공식 문서가 정한 것 (2026-10-01 확인)

- `type` 은 `direct`(1:1), `private`(일반 채널), `me`(나와의 대화), `bot`(봇이 만든 채널) 네 가지다.
- `status` 는 `system`, `normal`, `archived`, `deleted` 네 가지다.
- `displayed` 는 응답 예시에 「숨기기 여부」 라고만 적혀 있다. 방향은 실측으로 정했다.
- `updatedAt` 은 필드만 있고 무엇이 바뀔 때 갱신되는지 적혀 있지 않다. 그래서 「최근 활동」 이 아니라 「수정 시각」 으로 부른다.

### 실측

접근 가능한 대화방이 230개인 계정으로 집계했다.

- `size` 를 완전히 무시한다. `size=3` 이든 `1000` 이든 전체가 온다. 페이징 수단이 없어 필터와 정렬은 클라이언트에서 한다.
- `type` 은 `direct` 144개, `private` 86개였다. `me`, `bot` 방은 이 계정에 없었다.
- `status` 는 `normal` 229개, `system` 1개였다. `archived`, `deleted` 는 보지 못했다. `archivedAt` 이 있는 방은 2개였다.
- `displayed` 는 `true` 227개, `false` 3개였다.
- `displayed: false` 가 숨긴 방이다. 2026-10-13 에 그룹방을 숨기자 `true` → `false`(`false` 인 방 17개 → 18개), 해제하자 `false` → `true`(18개 → 17개)로 바뀌었다.
- `title` 이 빈 방이 154개였다. 1:1 방 144개 전부와 그룹방 10개다.
- `users.participants` 는 `{ type, member: { organizationMemberId } }` 배열이고 이름이 없다. `me` 는 같은 모양에 `role` 이 붙는다.
- `updatedAt` 은 밀리초가 붙은 ISO8601 이고 모두 `+09:00` 이었다.
- 그 밖의 키는 `id`, `capacity`, `createdAt`, `organization` 이다.
- `updatedAt` 상위 12개 방에서 `updatedAt` 과 최신 메시지의 `sentAt` 이 초 단위까지 같았다. 12개 표본의 관찰이라 방 설정 변경 같은 일로도 갱신되는지는 알 수 없다.

### 표 출력이 느린 이유

이름은 `common/v1/members/{id}` 를 고유 id 마다 불러 얻는다.
위 계정의 전체 표 출력은 약 27초였다. 고유 조회 대상이 145명이었고, 방마다 앞 3명만 조회해 줄어든 것은 1명이다.
시간 대부분은 요청 속도 제한(버스트 20, 초당 5건)에서 나온다. 줄이려면 멤버 이름 캐시가 필요하다.
