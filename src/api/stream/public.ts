import type { PublicHttp } from "@/api/public/http.js";
import type { StreamClient, GetStreamsParams, StreamListResponse } from "./types.js";
import { DoorayCliError } from "@/utils/errors.js";
import { toDoorayCliError } from "@/api/public/http.js";

/**
 * stream 영역의 공개 API 구현. 공용 HTTP 는 PublicHttp 가 맡는다.
 *
 * 공식 문서(Common > Streams, 2026-11-02 확인): 요청 시각 기준 최근 2주만 최신 활동순으로 준다. `size` 기본 20, 최댓값 200,
 * `before` 는 직전 응답의 `cursor`, `read` 는 읽음 필터다. 응답 건수가 `size` 보다 적어도 끝이 아니고 빈 배열이 끝이다.
 * 원소는 `{ type, [type]: 모델 }` 이고 `cursor` 예시는 `"1781768002000000000"` 같은 19자리 문자열이다.
 *
 * 2026-11-02 실측(읽기만)
 * - 2주 전체 5113건. `size=200` 한 페이지에 189건이 왔다(200건씩 30페이지 안팎).
 * - 그 189건의 type: mail 153, event 31, post 2, page 1, pageComment 1, schedule 1.
 * - `cursor` 는 나노초 timestamp 이고 그 페이지 마지막 원소의 시각과 수십 초 안에서 맞았다.
 * - 문서 예시에 없는 `event.createdAt`·`event.updatedAt` 이 온다. `pageComment` 에는 `wikiId` 가 더 온다.
 * - 189건 중 6건은 `createdAt` 과 `updatedAt` 이 달랐다. `schedule` 에는 활동 시각 필드가 없다(`startedAt` 은 일정 시각).
 * - 원소 시각은 최신순에서 최대 29초 어긋났다(1184건 중 29곳). 그래서 `--since` 는 원소 시각이 아니라 커서로 멈춘다.
 * - `read=false` 로 받은 200건 중 `read: true` 는 없었다.
 */
export function createStreamPublic(http: PublicHttp): StreamClient {
  return {
    async getStreams(params?: GetStreamsParams): Promise<StreamListResponse> {
      try {
        return await http.api
          .get("common/v1/streams", {
            searchParams: {
              ...(params?.size != null && { size: params.size }),
              ...(params?.before && { before: params.before }),
              ...(params?.read != null && { read: params.read }),
            },
          })
          .json<StreamListResponse>();
      } catch (e) {
        throw await toDoorayCliError(e);
      }
    },
  };
}
