import type { MemberClient } from "../api/member/types.js";
import type { CachedMe } from "../cache/types.js";
import { getMe, setMe, isExpired } from "../cache/store.js";
import { ME_TTL_MS } from "../cache/types.js";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_PARAM_ERROR } from "../utils/exit-codes.js";
import type { ApiPace } from "../utils/bulk-budget.js";

/**
 * 내 정보를 캐시에서 읽고, 없거나 TTL 이 지났으면 API 로 다시 받는다.
 * `orgId` 가 빈 캐시는 만료와 같게 본다. API 키 방식의 `dooray setup` 은 연결 확인 때 이 함수를 불러 캐시를 채운다.
 */
export async function ensureMe(client: MemberClient, pace?: ApiPace): Promise<CachedMe> {
  const entry = await getMe();
  if (entry && !isExpired(entry.updatedAt, ME_TTL_MS) && entry.data.orgId) {
    return entry.data;
  }
  const res = pace ? await pace(() => client.getMe()) : await client.getMe();
  const orgId = res.result.defaultOrganization?.id ?? "";
  if (!orgId) {
    throw new DoorayCliError(
      "orgId를 확인할 수 없습니다 (getMe 응답에 defaultOrganization.id 누락). dooray cache clear 후 재시도하세요.",
      EXIT_PARAM_ERROR,
    );
  }
  const cached: CachedMe = {
    id: res.result.id,
    name: res.result.name,
    orgId,
  };
  await setMe(cached);
  return cached;
}
