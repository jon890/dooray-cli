import { apiPath } from "./api-path.js";
import type { ChannelThreadRequest, LogThreadRequest } from "@/api/messenger/types.js";

export interface ThreadRequest {
  path: string;
  json: ChannelThreadRequest | LogThreadRequest;
}

/**
 * 스레드 생성 요청의 경로와 body 를 만든다.
 *
 * 응답 모양은 공식 문서가 스스로 어긋나 호출해서 확인했다. `POST /channels/{channel-id}/logs` 절은
 * `threads/create-and-send` 응답의 `$.result.threadChannelId` 를 넣으라고 적지만, 그 API 의 응답 예시에도
 * 실제 응답에도 `threadChannelId` 는 없다. 실제 응답은 `{ result: { id, channelId } }` 이고
 * `channelId` 가 새로 만들어진 스레드 채널 id 다(요청에 넣은 대화방 id 와 다르다).
 * 그 id 로 `POST /channels/{id}/logs` 를 보내면 스레드에 붙는다. 그래서 스레드에 잇는 명령을 따로 두지 않고
 * `channel-send` 를 쓰며, `thread-send --quiet` 은 `id` 가 아니라 `channelId` 를 낸다.
 *
 * `thread-send` 가 `--log` 유무로 두 endpoint 를 가른다. `channel-send --thread` 로 흡수하지 않는 것은
 * 그 명령은 id 하나를 내고 스레드는 log-id 와 스레드 채널 id 둘을 내 출력 모양이 갈리기 때문이다.
 *
 * - `logId` 가 있으면 `logs/{logId}/threads/create-and-send` 를 호출하고 body 는 `{ text }` 뿐이다.
 *   `threadText` 는 이 경로에서 받지 않으므로 무시한다.
 * - `logId` 가 없으면 `threads/create-and-send` 를 호출하고, `threadText` 가 주어졌을 때만
 *   그 키를 body 에 넣는다. 빈 문자열을 그대로 보내면 빈 메시지가 스레드에 생기기 때문이다.
 */
export function buildThreadRequest(
  channelId: string,
  text: string,
  opts?: { logId?: string; threadText?: string },
): ThreadRequest {
  if (opts?.logId) {
    const json: LogThreadRequest = { text };
    return {
      path: apiPath`messenger/v1/channels/${channelId}/logs/${opts.logId}/threads/create-and-send`,
      json,
    };
  }

  const json: ChannelThreadRequest = { text };
  if (opts?.threadText) {
    json.threadText = opts.threadText;
  }
  return {
    path: apiPath`messenger/v1/channels/${channelId}/threads/create-and-send`,
    json,
  };
}
