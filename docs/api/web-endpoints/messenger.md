# messenger 웹 경로 실측

2026-11-14 실측했다. 공통 규칙과 공식 문서는 [색인](../web-endpoints.md)에 있다.
읽기와 쓰기를 실측했다. 쓰기는 내 「나와의 대화방」 에서만 했고 `[cli-web-probe]` 메시지는 모두 지웠다(남은 것 0건). 다른 사람의 대화방에 보내는 것은 같은 요청이지만 실측 장소 규칙상 확인하지 못했다.

메신저 웹 경로는 `/messenger/v1/api/...`, `/messenger/v3/api/...` 다. 다른 영역의 `/v2/wapi/...` 와 달리 `Dooray-Api-Version` 헤더를 보내지 않는다. 응답은 `{header, result: {content: …}}` 꼴이다.
웹 화면은 실시간 연결(WebSocket `/messenger/v5/ws/...`)도 쓴다. 이 CLI 는 쓰지 않는다.

## 경로와 쿼리

| 메서드 | 웹 경로 | 쿼리 | 실측 결과 |
| --- | --- | --- | --- |
| getMessengerChannels | GET `/messenger/v3/api/members/me/favorites` | `responseType=all`, `flags=system,normal,archived` | `result.content.channels[]` 에 내가 속한 방이 모두 온다(실측 계정 157개). `flags=normal` 만 주면 보관·시스템 방이 빠진다(154개). 쿼리가 없으면 155개다. 공식 목록은 보관·시스템 방도 주므로 세 값을 모두 보낸다 |
| getChannelLogs | GET `/messenger/v1/api/channel/{channelId}/logs` | `limit`, `setLastChannel=false` | `result.content` 에 `channelId`, `logs[]`, `hasPrev`, `isFirst`. 오래된 것이 앞이다(공식은 최신이 앞). `limit` 은 1000 까지 받고 1001 은 1000 건으로 잘린다. 화면은 `setLastChannel=true` 를 보내 「마지막에 연 방」 을 바꾼다. CLI 는 `false` 로 둔다 |
| sendChannelMessage | POST `/messenger/v1/api/channelLogs/{channelId}` | 본문 `{text, token}`. `token` 은 클라이언트가 만드는 UUID 다 | 결과 `result.content{id, channelId, senderId, seq, sentAt, text, …}`. SESSION 만으로 성공. 같은 token 을 두 번 보내도 서로 다른 메시지가 생겨 멱등이 아니다 |
| sendDirectMessage | (대응 경로 없음) | | 웹에는 상대 id 로 보내는 경로가 없다. 대화방 목록에서 나와의 대화방(`type: me`)이나 이미 있는 1:1 방(`direct`)을 찾아 위 경로로 보낸다. 나와의 대화방만 실측했다 |
| createChannelThread, createLogThread | POST `/messenger/v1/api/thread-channels` 뒤 `channelLogs/{threadChannelId}` | 본문 `{parentChannelId, parentChannelLogId, capacity: 1, type: "thread", members: [내 id], isPublic: false}` | 결과 `result.content.channelId` 가 스레드 채널이다. 그 채널에 `channelLogs` 로 보내면 스레드 글이 된다. 내 id 는 `GET /messenger/v1/api/members/me?v=0.2.0` 의 `content.id` 이고 메시지의 `senderId` 와 같다. 이미 스레드가 있는 로그에 다시 만들면 HTTP 200 에 `resultCode -300101`(`CHANNEL_ALREADY_EXISTS_ERROR`)이라, 내 글타래 목록(`GET /messenger/v2/api/thread-channels?size=1000&page=N`)에서 `parentChannelLogId` 로 기존 채널을 찾아 쓴다. 목록 원소는 `channelId`·`parentChannelId`·`parentChannelLogId`·`totalCount` 등을 담고, 최신순이 아니라서 `size=20` 첫 페이지에 새 스레드가 없었다. `size=1000` 한 번에 289개가 모두 왔고 `page` 로 다음 페이지를 받는다. 이 목록의 `totalCount` 는 받은 개수라 전체 수가 아니다. 부모 로그에서 스레드를 바로 찾는 경로는 없었다(`channel/…/logs/{id}` 등은 403) |
| downloadMessengerFile | GET `/messenger/v2/api/channel/{channelId}/file/{fileId}` | 없음 | SESSION 만으로 HTTP 200 에 `content-disposition: attachment` 와 본문이 바로 온다. 리다이렉트가 없다. 틀린 파일 id 는 HTTP 200 에 본문과 `content-disposition` 이 없다 |
| (메시지 삭제) | DELETE `/messenger/v1/api/channels/{channelId}/logs/{logId}` | 없음 | CLI 가 쓰지 않는다. 실측 메시지를 지우는 데만 썼다. `channelLogs`·`channel/…/logs` 경로로는 403 이다 |

## 메시지 리액션

2026-11-24 나와의 대화방에서 웹 메신저 요청을 확인했다.

| 요청 | 입력 | 응답 |
| --- | --- | --- |
| GET `/messenger/v1/api/channel/{channelId}/logs` | `logId`, `direction=both`, `limit=1`, `setLastChannel=false` | `result.content.logs` 에 대상 메시지가 온다. 메시지의 `reactions` 는 리액션 ID 배열이다. 각 ID의 상세는 `result.references.reactionMap` 에 있으며, `value` 와 `members[].memberId` 로 이름과 참여자를 확인한다 |
| POST `/messenger/v1/api/channels/{channelId}/logs/{logId}/reactions` | JSON `{"value":"+1"}` | HTTP 200. `result.content` 에 `id`, `channelId`, `logId`, `value`, `count`, `members` 가 온다 |
| DELETE `/messenger/v1/api/channels/{channelId}/logs/{logId}/reactions/{reactionId}` | 본문 없음 | HTTP 200. `result.content` 는 POST 와 같은 구조다 |

웹 서버는 별칭과 등록되지 않은 이름도 받아들인다. CLI 는 웹 화면에서 표시를 확인한 대표 이름만 받는다.
CLI 는 쓰기 전에 조회한 메시지의 대화방 ID를 확인한다. 제거할 때는 `GET /messenger/v1/api/members/me?v=0.2.0` 에서 받은 내 ID가 해당 리액션의 참여자 목록에 있어야 한다.

대화방 목록은 `me`·`direct`·`private`·`bot` 네 종류가 왔다. 화면은 `me` 방(나와의 대화) 하나를 갖는다.

## 공식 응답 필드와 변환

### 대화방 목록

공식 필드: id, title, organization(id), type, users(participants), me(type, member, role), capacity, status, createdAt, updatedAt, displayed, role, archivedAt, 최상위 totalCount.

| 웹(`channels[]`) | 공식 | 변환 |
| --- | --- | --- |
| `channelId` | `id` | 그대로(문자열) |
| `title` | `title` | 그대로 |
| `orgId` | `organization.id` | 객체로 감싼다 |
| `type` | `type` | `direct`·`private`·`me`·`bot` 그대로 |
| `members[]`(id 배열) | `users.participants[]` | `{type: "member", member: {organizationMemberId}}` 로 바꾼다 |
| `memberId`, `role` | `me`, `role` | `me: {type: "member", member: {organizationMemberId: memberId}, role}`. `role` 은 웹 값(`creator`, `member`)이다. 공식 `admin` 은 `management.adminIds` 로 판정할 수 있으나 확인하지 못했다 |
| `capacity` | `capacity` | 그대로 |
| `flag` | `status` | `normal`·`system`·`archived` 문자열. 숫자 `status`(전부 `2`)는 쓰지 않는다. `deleted` 는 이 계정에서 오지 않았다 |
| `createdAt`, `updatedAt` | 같은 이름 | 웹은 epoch 밀리초 숫자다. `+09:00` 오프셋을 단 ISO 8601 로 바꾼다(공식 예시와 같다) |
| `displayed` | `displayed` | 그대로 |
| (없음) | `archivedAt` | 웹에 보관 시각이 없어 키를 만들지 않는다 |
| (개수) | `totalCount` | 배열 길이 |

웹에만 있는 `scope`, `seq`, `starred`, `readSeq`, `unreadCount`, `preferences`, `management`, `image` 등은 내지 않는다.
제목이 빈 방(`direct` 와 일부 `private`)은 공식과 같이 빈 문자열이다.

### 메시지 목록

공식 문서에는 이 경로(`GET /messenger/v1/channels/{id}/logs`)가 없다. 기준은 [ADR-061](../../adr/061-messenger-logs-read.md)·[ADR-072](../../adr/072-messenger-file-download.md) 가 적은 공개 API 응답(`MessengerLog`)이다.

| 웹(`logs[]`) | 공개 API | 변환 |
| --- | --- | --- |
| `id`, `seq` | `id`, `seq` | 그대로 |
| `senderId` | `sender` | `{type: "member", member: {organizationMemberId: senderId}}` |
| `sentAt` | `sentAt` | epoch 밀리초를 `+09:00` ISO 8601 로 |
| `text` | `text` | 그대로 |
| `type`(숫자 코드) | `type`(`FILE`·`REPLY` 등 문자열) | 확인한 대응만 바꾼다: `4`(`file` 객체가 있다)→`FILE`, `10`(`originalLogId` 가 있다)→`REPLY`. 나머지 코드(`0`·`1`·`2`·`6`·`9`)는 대응을 확인하지 못해 `type` 키를 만들지 않는다 |
| `file{id, title, fileName, fileSize, mimeType}` | `file` | 이 다섯 필드만 낸다. 썸네일·DRM 등은 뺀다 |
| `thread{channelId, totalCount, lastUpdatedAt}` | `thread` | 같은 이름과 모양이다. `totalCount` 는 문자열이다 |
| `hasPrev` | 최상위 `hasMore` | 그대로 |

- 순서는 뒤집어 최신이 앞이 되게 한다. `getChannelLogs` 의 호출자(`messenger logs`)가 다시 뒤집어 보여 준다.
- 웹 메시지에는 `attachments`(링크 미리보기, 봇 카드), `reactions`, `customName`, `format` 이 붙는다. 공개 API 필드가 아니라 내지 않는다.

공개 API 와 같은 방의 같은 구간을 비교하는 것은 API 복구 뒤 후속 확인이다(스펙 DECISION26).

## 파일 보내기와 대화방 주소

2026-12-08 나와의 대화방에서 웹 메신저 요청을 확인했다. 실측 메시지는 모두 지웠다.

| 요청 | 입력 | 응답 |
| --- | --- | --- |
| POST `/messenger/v1/api/channel/{channelId}/file` | multipart 필드 `attach`(파일 본체), `fileName`, `mimeType`, `token`(클라이언트가 만드는 UUID). 경로의 `channel` 은 단수다. 글 보내기의 `channelLogs` 와 다르다 | HTTP 200. 요청 하나가 업로드와 메시지 생성을 함께 한다. `result.content` 는 `id`(로그 id), `channelId`, `type: 4`, `text`(파일 이름), `seq`, `sentAt`, `token`, `file{id, channelId, title, fileName, fileSize, mimeType, …}` 이다 |
| 같은 경로에 스레드 채널 id | 위와 같다 | 스레드가 없으면 화면은 먼저 `thread-channels` 로 스레드를 만들고(위 "경로와 쿼리" 표) 그 채널 id 로 올린다. 응답 `channelId` 가 스레드 채널 id 다 |

- 세션 쿠키 외에 `Accept: application/json, text/plain, */*` 와 `X-Client-Request-Id`(임의 문자열)만 보였다. CSRF 헤더는 없었다.
- 입력창에 글을 쓴 채 파일을 넣어도 파일만 바로 전송되고 글은 입력창에 남았다. 글과 파일은 한 메시지로 묶이지 않는다.
- 파일 두 개를 한 번에 넣으면 같은 요청이 파일마다 나가고 메시지가 둘 생긴다.
- 파일 카드에 보낸 날로부터 2주인 다운로드 기한이 보인다. 크기 상한은 화면에 안내가 없었고 큰 파일은 보내 보지 않았다.
- 파일 메시지도 위 메시지 삭제 요청으로 지워진다.

대화방 주소는 아래와 같다.

| 주소 | 결과 |
| --- | --- |
| `/messenger` | 서버에 기록된 마지막 대화방을 연다. 목록에서 방을 눌러도 주소창은 바뀌지 않는다. 방을 열 때 `logs?setLastChannel=true` 로 마지막 대화방을 바꾼다 |
| `/messenger/popup/{channelId}` | 대화방 메뉴의 "새 창 열기" 가 쓰는 주소다. 새 탭에서 바로 열어도 마지막 대화방과 관계없이 그 방이 메시지 목록과 입력창이 있는 단독 화면으로 열린다. 나와의 대화방과 그룹방에서 같은 꼴이었다 |
| `/messenger/popup/{스레드 channelId}` | 빈 화면. 스레드를 바로 여는 주소는 찾지 못했다 |
| `/messenger/{channelId}` | 오류 화면 |
| `/messenger?channelId={channelId}` | 쿼리를 무시하고 마지막 대화방을 연다 |
| `/messenger/channels/{channelId}` | 로그인 주소(`/auth/signin?nextUrl=…`)와 오가다 `ERR_TOO_MANY_REDIRECTS` |

메시지와 대화방 메뉴에 링크 복사 항목은 없었다.

## 미실측

- 다른 사람의 대화방과 그 대화방의 스레드에 보내는 것. 같은 요청이지만 실측 장소 규칙상 확인하지 못했다. 스레드 `members`·`isPublic` 값은 나와의 대화방 기준이다.
- 대화방이 없는 상대에게 처음 보내는 경로. 웹에서 대화방을 만드는 요청을 확인하지 않았고, CLI 는 요청 전에 종료 코드 3 으로 끝낸다.
- `type` 숫자 코드 `0`·`1`·`2`·`6`·`9` 의 문자열 대응.
- 메신저 파일 업로드의 크기 상한과 상한을 넘었을 때의 응답.
- 1:1 방에서 `/messenger/popup/{channelId}` 가 여는 화면.
