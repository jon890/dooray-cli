# 메신저의 공식 문서에 없는 endpoint

CLI 가 API 키로 부르는 아래 두 경로는 공식 API 문서에 없다. 둘 다 읽기 전용이다.
문서에 실린 경로와 달리 호환을 약속받지 못해 예고 없이 막히거나 응답이 바뀔 수 있다.

| 경로 | 명령 | 문서에 없다고 확인한 날짜와 절 |
| --- | --- | --- |
| `GET /messenger/v1/channels/{channel-id}/logs` | `messenger logs`, `messenger my-messages` | 2026-09-21, Messenger > Channels 절 |
| `GET /messenger/v1/channels/{channel-id}/files/{file-id}` | `messenger file download` | 2026-10-21, Messenger 절 |

사용자 경고는 `README.md`, `docs/guide/messenger.md`, 스킬 문서, 각 명령의 `--help` 에 둔다.

## 메시지 목록

### 공식 문서 확인

2026-09-21 에 공식 문서를 화면으로 열어 확인했다. 그 절의 endpoint 11개에 이 경로가 없다.
`GET` 은 `/messenger/v1/channels` 하나뿐이다. 같은 `.../logs` 경로의 `POST`, `PUT`, `DELETE` 는 실려 있는데 `GET` 만 빠져 있다.

### 실측

- 응답은 `{ header, result, hasMore }` 이고 `totalCount` 는 없다.
- 로그 항목은 `id`, `seq`, `sender`, `sentAt`, `text`, `type`, `flags` 를 가진다.
- `size` 는 동작하고 상한은 1000 이다. `size=3` 은 3건, `size=100` 은 100건, `size=5000` 은 1000건이 온다.
- 페이징 수단이 없다. `page=1` 과 `page=2` 가 같은 구간을 돌려준다. 커서 이름 여섯 가지(`beforeSeq`, `before`, `seq`, `fromSeq`, `lastSeq`, `until`)는 모두 무시됐다. 날짜 파라미터도 무시된다.
- `hasMore` 는 1000건을 받아도 `true` 다. 더 있다고만 알리고 가져갈 방법은 없다.
- `seq` 내림차순이다. 최신이 배열 앞이다.
- `sender` 는 `{ type, member: { organizationMemberId } }` 이고 이름이 없다.
- `sentAt` 은 확인한 응답에서 모두 `+09:00` 이었다. 다른 offset 은 보지 못했다.

2026-10-21 실측에서 아래 필드도 확인했다.

- `file` 은 `{ id, title, fileName, fileSize, mimeType, ... }` 이고 `fileSize` 는 숫자다. `type` 이 `FILE` 인 메시지에 붙고 `REPLY` 에 붙는 경우도 있다. 그래서 파일 판정은 `type` 이 아니라 `file` 유무로 한다. `FILE` 메시지의 `text` 는 파일명과 같다.
- `thread` 는 `{ channelId, totalCount, lastUpdatedAt }` 이고 스레드가 달린 메시지에만 온다. `totalCount` 는 문자열 숫자다. `channelId` 를 `messenger logs` 에 넣으면 스레드 댓글이 조회된다.
- `attachments`, `originalLog`, `reactions`, `customName` 도 온다. CLI 표는 다루지 않는다.

### 바꾸면 안 되는 것

- `-n` 이 1000 을 넘으면 1000 으로 자르지 않고 거부한다. 잘라 주면 그 이전 메시지가 없는 것처럼 보인다.
- `logs` 에 날짜 필터를 두지 않는다. 최근 1000건 안에 그 날짜가 없으면 조용히 빈 결과가 나와, 범위 밖이라는 사실과 구분되지 않는다. `my-messages --since` 는 받은 최근 N건이 그 시각까지 닿지 않으면 stderr 로 알린다.
- 스레드 댓글을 `logs` 에서 자동으로 펼치지 않는다. 스레드 수만큼 호출이 늘어난다.

## 첨부 파일 받기

### 공식 문서 확인

2026-10-21 에 headless Chrome 으로 공식 문서를 렌더해 확인했다. Messenger 절의 endpoint 11개에 이 경로가 없다.
렌더한 전체 endpoint 145개는 `official-endpoints.txt` 와 같았다. 스냅샷이 낡아서 빠진 것이 아니다.

### 실측 (2026-10-21)

- api 서버는 항상 307 을 준다. `location` 은 `file-api` 호스트의 `/downloads/messenger/v1/channels/{channelId}/files/{fileId}` 이고 쿼리가 없다.
- 업무 첨부와 달리 `media=raw` 를 붙여도 안 붙여도 307 이라 보내지 않는다.
- `location` 은 `Authorization` 헤더를 붙여야 받는다. 붙이면 200 이고 `content-type` 은 원본 `mimeType`, 바이트 수는 `fileSize` 와 같다. 없으면 401 이다.
- `content-disposition` 은 `attachment;fileName="<이름>";` 이다. 키 `fileName` 에 대소문자가 섞여 있다.
- api 서버는 채널과 파일 조합을 검증하지 않는다. 다른 대화방의 파일 id, 없는 파일 id, 없는 채널 id 모두 307 을 받고 `file-api` 가 본문 없는 404 를 준다. 세 경우를 응답으로 구분할 수 없어 CLI 가 안내 문구를 만든다.
- 스레드에 올라온 파일은 스레드 channelId 로도, 부모 대화방 channelId 로도 받아진다. 바이트 수가 같았다.
- 대화방 멤버가 아닌 채널의 파일을 받으면 어떻게 되는지는 확인하지 못했다.

### 바꾸면 안 되는 것

- log id 로 받는 방식은 두지 않는다. 로그 조회가 한 번 더 붙고, 그 조회는 최근 1000건까지라 오래된 메시지의 파일을 찾지 못한다.
