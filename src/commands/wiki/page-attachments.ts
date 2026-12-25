/** `wiki page edit` 과 `wiki page replace` 가 첨부 표시 누락을 확인할 때 쓰는 첨부 목록. */
import type { WikiPageDetail } from "@/api/wiki/types.js";

/**
 * 첨부 누락 검사에 넘길 목록. 인라인 이미지는 본문 참조의 id 가 `attachFileId` 였어서 그 값도 함께 넣는다.
 * `attachFileId` 는 공식 문서 안에서 서술이 갈려(`api/wiki/types.ts`) 없으면 `id` 만으로 확인한다.
 * 일반 첨부의 본문 참조 형태는 실측하지 못해 `id` 와 `attachFileId` 를 모두 후보로 둔다.
 */
export function wikiAttachments(page: WikiPageDetail): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const f of [...(page.files ?? []), ...(page.images ?? [])]) {
    out.push({ id: f.id, name: f.name });
    if (f.attachFileId && f.attachFileId !== f.id) out.push({ id: f.attachFileId, name: f.name });
  }
  return out;
}
