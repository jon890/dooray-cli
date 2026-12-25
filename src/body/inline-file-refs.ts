// 본문에 삽입된 파일도 `post file download-all` 의 대상으로 삼는다(이유는 그 명령의 머리 주석).
// 마크다운과 HTML 을 구별하지 않는다. 두 형식 모두 `/files/<id>` 문자열을 담는다.
// `dooray://<orgId>/files/<id>` 링크도 같은 문자열을 담아 함께 찾는다.
// 정규식이라 코드 블록 안의 문자열도 잡는다. 더 받아도 손해가 없어 구별하지 않는다.
const INLINE_FILE_REF = /\/files\/(\d+)/g;

/** 본문에서 `/files/<id>` 형태로 참조된 파일 id 를 뽑는다. 순서를 유지하고 중복을 없앤다. */
export function extractInlineFileIds(body: string): string[] {
  if (!body) return [];

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const match of body.matchAll(INLINE_FILE_REF)) {
    const id = match[1];
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
