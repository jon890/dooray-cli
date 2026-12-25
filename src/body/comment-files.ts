/**
 * Dooray 댓글/post 본문에 첨부 파일을 표시하는 reference 다. `post comment file *` 의 동작 근거도 여기 적는다.
 * 이미지: `![filename](/files/<fileId>)`, 그 외: `[filename](dooray://<orgId>/files/<fileId>)`
 * 이미지인지는 확장자(png, jpg, jpeg, gif, webp, bmp, svg, avif, heic. 대소문자 무시)로 정한다.
 * 모두 이미지 마크다운으로 넣으면 비이미지 파일이 깨진 이미지가 되어 열 수 없다.
 * 파일 내용·MIME 은 검사하지 않는다. 추가 I/O 와 판별 의존성에 비해 확장자로 충분하다. 확장자가 틀리면 다르게 보일 수 있다.
 *
 * ## 댓글 첨부 API 의 한계
 *
 * 댓글 전용 첨부 endpoint 는 없다. 그래서 댓글 조회·수정 API 와 업무 단위 파일 API 를 조합한다.
 * 본문 참조는 공개 API 로 가능한 유일한 경로다.
 * 웹 UI 의 댓글 첨부는 본문에 아무것도 넣지 않고 댓글의 `files` 에만 연결을 만들며, 이 연결이 첨부 카드가 된다.
 * 공개 API 로는 이 연결을 만들 수 없다. 세 갈래를 시험해 모두 실패했다 (2026-08, v0.15.1).
 * - 댓글 생성·수정 요청의 `files`·`fileIds`: 요소 형태를 바꿔도 저장되지 않는다. 그런데 `resultCode: 0`,
 *   `isSuccessful: true` 를 돌려주고 조회하면 비어 있어, 호출하는 쪽은 실패를 알 수 없다.
 * - 댓글 단위 업로드 endpoint: `api` 와 `file-api` 모두 404
 * - 업무 단위 업로드에 `logId` 추가: 200 이지만 댓글에 연결되지 않는다
 * 공식 「파일 업/다운로드 관련 API 가이드」(2026-05-21 갱신)도 업무·드라이브·위키 단위만 적는다.
 *
 * 조회는 된다. 댓글 단건 응답에는 `files` 가 있고 목록 응답(`GET .../logs`)에만 이 키가 없다.
 * 단건 응답의 `name`·`size` 는 항상 `null` 이라 업무 첨부 목록으로 채운다. 그 조회가 실패해도 목록은 내고 못 채운 값만 `-` 로 둔다.
 *
 * ## 일반 파일 링크 형식 (Issue #272, 2026-12)
 *
 * 일반 파일도 `/files/<id>` 로 넣었더니 웹에서 정상으로 내려받아지지 않았고, `dooray://<orgId>/files/<id>` 로 고치면 받아졌다.
 * 공식 API 문서에 본문 파일 링크 형식이 없어 웹 편집기 스크립트를 읽어 확인했다.
 * - 편집기는 업무 파일을 `[이름](dooray://${tenantId || orgId}${downloadUrl})` 로 넣는다. `downloadUrl` 은 `/files/<fileId>` 다.
 * - 업무 링크·멘션도 같은 `tenantId || orgId` 를 앞에 둔다. 웹 편집기가 넣은 멘션 링크의 앞 숫자는
 *   공개 API `getMe` 의 `defaultOrganization.id` 와 같았다.
 * - 붙여 넣은 이미지는 업로드 응답의 `downloadUrl`(없으면 `/files/<fileId>`)을 그대로 쓴다. 그래서 이미지는 `/files/<id>` 로 둔다.
 *   `dooray://` 로 통일하지 않는다.
 * 웹 편집기와 예전 CLI 의 링크를 함께 다뤄야 하므로 `list`·`delete`·첨부 손실 검사는 두 주소를 모두 파일 참조로 본다.
 *
 * ## upload 와 delete
 *
 * `upload` 는 업로드 뒤 참조를 덧붙이고, `delete` 는 참조를 모두 제거한 뒤 파일을 삭제한다.
 * 참조를 두고 파일만 지우면 본문에 깨진 링크가 남는다.
 * 두 단계라 원자적이지 않다. 부분 성공이면 stderr 안내와 0 이 아닌 종료 코드를 낸다.
 * fileId 는 업무 단위라, 다른 댓글이 같은 id 를 참조하면 `delete` 뒤에 그 링크가 깨진다.
 * `post file *` 안내로 대신하지 않는 것은 사용자가 댓글 첨부와 업무 본문 첨부를 구분하지 못하기 때문이다.
 *
 * 본문 형식별 문법은 `body-markup.ts` 가 소유한다.
 */

import { buildLink } from "./body-markup.js";
import { MARKDOWN_MIME } from "./body-input.js";

const IMAGE_FILE_EXTENSION_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i;

/**
 * 파일 링크 주소에서 `/files/<id>` 앞에 올 수 있는 `dooray://<orgId>` 를 받는 정규식 조각.
 * 예전 CLI 가 넣은 `/files/<id>` 와 웹 편집기·지금 CLI 가 넣는 `dooray://<orgId>/files/<id>` 를 함께 찾는다.
 */
export const DOORAY_FILE_URL_PREFIX_SOURCE = "(?:dooray://[^\\s/)]+)?";

export function appendFileReference(
  body: string,
  fileName: string,
  fileId: string,
  orgId: string,
  mimeType: string = MARKDOWN_MIME,
): string {
  const safeName = fileName.replace(/[\[\]]/g, "");
  const image = IMAGE_FILE_EXTENSION_RE.test(safeName);
  const ref = buildLink(mimeType, {
    text: safeName,
    url: image ? `/files/${fileId}` : `dooray://${orgId}/files/${fileId}`,
    image,
  });
  if (body.length === 0) return ref;
  const trailing = body.endsWith("\n") ? "" : "\n";
  return `${body}${trailing}\n${ref}`;
}

export interface RemoveFileReferenceResult {
  body: string;
  /** 본문에서 실제로 참조를 지웠는지. 호출부는 이 값으로 다음 단계를 정한다. */
  removed: boolean;
}

/**
 * `![*](/files/<fileId>)`, `[*](/files/<fileId>)`, `[*](dooray://<orgId>/files/<fileId>)` 를 찾는 정규식 조각.
 */
function markdownRefSource(escapedFileId: string): string {
  return `!?\\[[^\\]]*\\]\\(${DOORAY_FILE_URL_PREFIX_SOURCE}/files/${escapedFileId}\\)`;
}

/**
 * reference 를 본문에서 뺀다.
 * 줄 전체가 reference 면 그 줄을 지우고, 같은 줄에 다른 글이 있으면 reference 만 지운다.
 */
function stripRef(body: string, refSource: string): string {
  const lineRe = new RegExp(`^[ \\t]*${refSource}[ \\t]*$\\n?`, "gm");
  const inlineRe = new RegExp(refSource, "g");
  return body.replace(lineRe, "").replace(inlineRe, "");
}

/**
 * 댓글 본문에서 특정 fileId 의 reference 를 제거한다.
 *
 * `text/html` 본문에도 마크다운 정규식을 쓴다. HTML 앵커 표기는 확인되지 않았고
 * (`docs/api/body-format.md`), 예전 CLI 가 `text/html` 댓글에 마크다운
 * reference 를 평문으로 남겨 왔다. 그 본문을 지울 경로가 여기뿐이라
 * 빼는 쪽에는 형식 거절을 두지 않는다.
 *
 * `mimeType` 은 그래서 지금 분기에 쓰이지 않는다. HTML 앵커 표기를 확인하면
 * 이 값으로 갈라, 그 정규식을 먼저 시도하고 못 찾으면 마크다운으로 넘어간다.
 */
export function removeFileReference(
  body: string,
  fileId: string,
  mimeType: string = MARKDOWN_MIME,
): RemoveFileReferenceResult {
  const escaped = fileId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const next = stripRef(body, markdownRefSource(escaped));
  return { body: next, removed: next !== body };
}
