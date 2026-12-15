# messenger

## 대화방 찾기

`logs` 나 `channel-send --channel` 에 넘길 channelId 는 `channels` 로 찾는다.
이름으로도 넘길 수 있지만 이름 해석은 제목이 있는 방만 찾는다. 1:1 방은 제목이 비어 있어 id 로만 넘길 수 있다.

```bash
dooray messenger channels --search "홍길동"               # 그 사람과의 1:1 방, 그 사람이 낀 제목 없는 그룹방
dooray messenger channels --since 2026-09-20              # 그 날 이후 수정 시각(updatedAt)이 찍힌 방
dooray messenger channels --type private --search "배포"  # 제목에 "배포" 가 든 그룹방
CH=$(dooray messenger channels --search "홍길동" --type direct --quiet)
[ -n "$CH" ] && dooray messenger logs "$CH"   # 0건이면 아무것도 나오지 않는다
```

목록은 수정 시각(`updatedAt`) 최신순이다. 보관된 방, 숨긴 방, `status` 가 `normal` 이 아닌 방은 기본으로 빠지고 `--all` 로 포함한다.
**빈 결과를 방이 없다는 뜻으로 읽지 않는다.** 빠진 방이 있으면 stderr 에 `ℹ  숨긴 방 N개를 뺐다. --all 로 모두 본다.` 가 나온다. 그러면 `--all` 을 붙여 다시 찾는다.
`--type` 은 `direct`(1:1), `private`(그룹), `me`(나와의 대화), `bot`(봇이 만든 방) 을 받는다.
제목이 빈 방은 나를 뺀 참여자 이름으로 `DM: 홍길동`, `그룹: 가, 나, 다 외 N명`, `봇: 가 외 N명` 처럼 표시하고,
제목 없는 나와의 대화방은 `나와의 대화` 로 표시한다.
`--search` 는 이 표시 문구가 아니라 제목, 제목이 없으면 나를 뺀 참여자 전원의 이름에서 찾는다.
`DM:`·`외 N명` 같은 문구로는 걸리지 않으니 1:1 방만 보려면 `--type direct` 를 쓴다.
이름 조회에 실패한 참여자가 있으면 몇 명인지 stderr 로 알린다. 그 사람의 방이 없다는 뜻이 아니다.
**`--json` 은 서버 응답 원형이라 표시명이 없다.** 제목 없는 방은 `title` 이 빈 문자열이고 참여자는 id 로만 들어 있다.
`--quiet` 으로 id 를 받아 다른 명령에 넘길 때는 결과가 정확히 한 줄인지 먼저 확인한다.
0건이면 아무것도 내지 않고 종료 코드 0 으로 끝난다. 빈 값을 `logs` 에 넘기면 엉뚱한 방을 읽을 수 있으니 위 예시처럼 막는다.
여러 줄이 나와도 그대로 넘기지 않는다.
제목 없는 방의 이름을 만들려면 참여자마다 멤버 조회가 붙어, 1:1 방이 많으면 표 출력에 수십 초가 걸린다.
`--json`·`--quiet` 에 `--search` 를 주지 않으면 이 조회를 하지 않아 바로 끝난다.

## 메시지 읽기

`logs` 가 한 번에 가져올 수 있는 것은 1000건까지다. `-n` 에 1000 을 넘기면 조용히 잘리지 않고 에러로 끝난다. 날짜 필터는 없다.
그 이전은 `--before <messageId>` 로 이어 받는다. 받은 것 중 가장 오래된 메시지(`--json` 의 마지막 원소)의 id 를 넣으면 그보다 오래된 것만 온다. 웹 방식은 지원하지 않는다.
**그 대화방에 없는 id 를 넣어도 에러가 아니라 빈 결과가 온다.** 다른 방의 id 도 같으니 빈 결과만으로 끝까지 읽었다고 판단하지 않는다.
표에는 발신자 이름이 나오지만 `--json` 은 서버 응답 원형이라 발신자가 id 로만 들어 있다.
정렬도 원형을 따라 최신이 앞이다. 표와 `--quiet` 은 대화 순서대로 뒤집어 내보내므로 둘을 나란히 대조하지 않는다.
**표의 내용 열은 60자에서 자른다.** 메시지를 읽어 요약하거나 옮겨 적을 때는 표가 아니라 `--json` 으로 전문을 받는다.
가져온 것보다 오래된 메시지가 남아 있으면 다음 `--before` 값을 stderr 로 한 줄 알린다. stdout 에는 섞이지 않으므로 파싱에 영향이 없다.
**이 명령이 부르는 endpoint 는 공식 API 문서에 없다.** 보내는 쪽은 문서에 있고 읽는 쪽만 없다.
동작은 실제 호출로 확인했지만 호환을 약속받은 것이 아니므로 예고 없이 막힐 수 있다.
멈추면 곤란한 자동화라면 실패했을 때의 경로를 함께 둔다.

## 내가 보낸 메시지

`my-messages` 는 최근 대화방에서 내가 보낸 메시지만 모은다. 대화방 목록 1회와, 고른 방마다 로그 1회다.
방마다 최근 1000건이 상한이고 그 이전은 이어 받지 않는다. 이 로그 endpoint 는 공식 API 문서에 없다.

```bash
dooray messenger my-messages
dooray messenger my-messages --channels 10 --per-channel 100 --since 2026-09-01 --type direct
```

- 기본 `--channels 5 --per-channel 30` 의 호출은 목록 1 + 로그 5 다. 내 정보 캐시가 없으면 `members/me` 1회가 더해져 6 또는 7회다.
- 나는 그 멤버 id 다. `sender.type` 이 member 가 아니거나(봇, 웹훅) id 가 내가 아니면 뺀다. type 이 없어도 id 가 나면 남긴다.
- `--since` 는 대화방 `updatedAt` 과 메시지 `sentAt` 에 적용된다. 받아 온 최근 N건이 그 시각 이전까지 닿지 않으면 stderr 로 알리고, 그 이전 메시지는 가져오지 않는다.
- `--type` 과 `--all` 은 `channels` 와 같다.
- `--json` 은 서버 원형이 아니라 모은 배열이다. `channelId`, `type`, 제목이 있으면 `title`, `sentAt`, `text`, 스레드가 있으면 `thread.channelId` 를 담는다.
- `--delay` 기본 250, `--concurrency` 기본 1(최대 3), `--max-calls` 기본 40 이다. 상한에 닿으면 모은 메시지만 내고 종료 코드 6 이다.

## 메시지 삭제

```bash
dooray messenger delete "<channel>" <messageId>       # 터미널에서는 확인을 받는다
dooray messenger delete "<channel>" <messageId> -y
```

되돌릴 수 없다. 스레드 답글은 스레드 channelId 를 준다. 웹 방식은 지원하지 않는다.
**종료 코드 0 만으로 지워졌다고 보고하지 않는다.** 이미 지운 메시지를 다시 지워도 성공으로 끝난다. `logs` 로 다시 조회해 그 id 가 없는지 확인한다.

## 파일과 스레드

표의 마지막 참조 열에 다음 명령에 넣을 id 가 잘리지 않고 나온다.
파일이 붙은 메시지는 `파일 <fileId>`, 스레드가 달린 메시지는 `스레드(<댓글 수>) <channelId>` 이고 둘 다면 한 칸에 두 줄이다.
파일 메시지의 내용 열은 `[파일] <파일명> (<크기>)` 로 시작한다.

```bash
dooray messenger logs "<스레드 channelId>"                        # 스레드 답글 읽기
dooray messenger file download "배포알림" <fileId> -o ./files    # 원본 파일명으로 저장
```

**스레드 답글을 읽는 별도 명령은 없다.** `thread-send` 는 쓰기 전용이고, 읽기는 스레드 channelId 를 `logs` 에 넣는다.
표에 스레드가 있으면 stderr 에 `dooray messenger logs <스레드 channelId>` 안내가 한 줄 나온다.

`--json` 에서는 `file.id` 와 `thread.channelId` 로 같은 값을 얻는다. 파일 판정은 `type` 이 아니라 `file` 필드 유무로 한다. `REPLY` 에도 파일이 붙는다.
**`file download` 에는 그 파일이 올라온 대화방을 준다.** 스레드의 파일은 스레드 channelId 와 그 스레드가 달린 대화방 channelId 어느 쪽으로도 받아진다.
조합이 틀린 경우와 파일이 없는 경우는 같은 "파일을 찾지 못했다" 에러라 구분되지 않는다.
**이 명령이 부르는 endpoint 도 공식 API 문서에 없다.** 예고 없이 막힐 수 있다.

## 스레드에 보고 쌓기

진행 상황을 여러 번 보고할 때는 대화방 본문에 늘어놓지 말고 스레드에 쌓는다.
`thread-send --quiet` 이 내는 값은 log-id 가 아니라 새로 만들어진 스레드 채널의 id 이고,
그 값을 `channel-send --channel` 에 주면 메시지가 스레드에 붙는다.

```bash
THREAD=$(dooray messenger thread-send --channel "배포알림" --body "v1.2.3 배포" --quiet)
dooray messenger channel-send --channel "$THREAD" --body "빌드 통과"
dooray messenger channel-send --channel "$THREAD" --body "배포 완료"
```

## 웹 방식에서 보내기

웹 방식의 `messenger send --to` 는 이미 있는 1:1 방(또는 나와의 대화)에만 보낸다. 상대와 대화방이 아직 없으면 종료 코드 3 으로 멈추고 새 방을 만들지 않는다.

## 대화방에 파일 보내기

`send`와 `channel-send`는 `--file`을 여러 번 받는다. 본문 옵션을 함께 주면 글을 먼저 보내고, 파일을 입력 순서대로 하나씩 보낸다. 파일만 주면 편집기를 열지 않는다.

`thread-send`도 `--file`을 받는다. 순서는 대화방 글, 스레드 첫 글, 스레드 파일이다. `--log`로 기존 메시지에 스레드를 열면 그 로그의 스레드에 파일을 붙이고, 스레드 첫 글은 `--body`나 `--body-file`이다. `--log`도 `--body`도 `--body-file`도 없으면 요청 없이 종료 코드 3이다. 스레드 첫 글은 없어도 된다.

```bash
dooray messenger thread-send --channel "배포알림" --body "배포" --thread-body "첫 글" --file ./report.html
```

`--quiet`은 스레드 채널 id 한 줄이다. 중간에 실패하면 stderr의 `channel-send --channel <스레드 채널 id> --file ...` 예시로 남은 파일을 그 스레드에 보낸다. 스레드 채널 id 가 없으면 그 예시는 내지 않고 `스레드 채널 id: 없음` 만 적는다. 이미 보낸 메시지는 지우지 않는다.

```bash
dooray messenger send --to user@example.com --file ./report.html
dooray messenger channel-send --channel "배포알림" --body "검증 결과" --file ./report.html --file ./results.txt
```

API 키 방식에서도 파일을 주면 글과 파일을 모두 저장한 웹 세션으로 보낸다. 브라우저에서 꺼낸 SESSION 쿠키는 `dooray config set session-cookie -`로 저장한다. 파일 전송은 공식 API 문서에 없는 경로라 예고 없이 막힐 수 있다.

모든 파일을 읽은 뒤에 전송한다. `--file`은 로컬 파일 경로를 받으며 `-`로 표준 입력을 받을 수 없다. 성공하면 `--json`은 전송한 메시지 배열이다. `send`와 `channel-send`의 `--quiet`은 각 메시지의 log-id를 한 줄씩 출력한다. `thread-send`의 `--quiet`은 스레드 채널 id 한 줄이다. 중간에 실패하면 stderr에서 보낸 메시지와 남은 파일을 확인할 수 있다.

## 대화방 웹 주소

`channels` 표의 마지막 칸은 그 대화방의 단독 창이다. 주소는 `<웹 주소>/messenger/popup/<channelId>` 이다. 호스트는 설정한 클라우드와 테넌트로 정한다. `dooray.com` 으로 고정하지 않는다. 공식 주소가 아니라 예고 없이 바뀔 수 있다.

`--json` 은 `--with-url` 일 때만 각 대화방에 `webUrl` 을 더한다. 옵션이 없으면 지금 응답과 같다. 주소를 정할 수 없으면 표는 칸을 비우고 `dooray setup` 안내를 한 번 낸다. `--with-url` 은 종료 코드 4 다.

## 메시지 리액션

```bash
dooray messenger react "<channel>" <messageId> --emoji +1
dooray messenger react "<channel>" <messageId> --emoji +1 --remove
```

- 대화방 이름 또는 ID를 넣는다. 메시지 ID는 `messenger logs` 에서 확인한다.
- 지원하는 대표 이름은 `dooray messenger react --help` 에 나온다. 이모지 문자, 별칭, 목록에 없는 이름은 거절한다.
- API 키 방식에서도 저장한 웹 세션을 쓴다. 세션이 없거나 만료되면 종료 코드 3으로 끝난다. 공식 API 문서에 없는 경로라 예고 없이 막힐 수 있다.
- `--json` 은 `channelId`, `messageId`, `emoji`, `status`(`added` 또는 `removed`)를 내고 `--quiet` 은 메시지 ID만 낸다.
사용자에게 메신저에서 1:1 대화를 먼저 시작하게 하거나 API 키 방식으로 바꿀지 묻는다.
