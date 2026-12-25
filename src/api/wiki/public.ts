import { uploadBlob } from "@/utils/upload-blob.js";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { PublicHttp } from "@/api/public/http.js";
import type { WikiClient, CreateWikiCommentApiResponse, CreateWikiCommentRequest, CreateWikiPageRequest, CreateWikiPageResponse, GetWikisParams, MoveWikiPageRequest, UpdateWikiCommentRequest, UpdateWikiPageContentRequest, UpdateWikiPageRequest, UpdateWikiPageTitleRequest, UploadWikiPageFileResponse, WikiCommentDetailResponse, WikiCommentListResponse, WikiListResponse, WikiPageFileType, WikiPageResponse, WikiPagesResponse } from "./types.js";
import type { DoorayApiUnitResponse } from "@/api/common/types.js";
import { apiPath } from "@/api/api-path.js";
import { DoorayCliError } from "@/utils/errors.js";
import { fallbackFileName, parseContentDispositionFileName } from "@/utils/content-disposition.js";
import { fileStatusExitCode, toDoorayCliError } from "@/api/public/http.js";

/** wiki 영역의 공개 API 구현. 공용 HTTP 는 PublicHttp 가 맡는다. */
export function createWikiPublic(http: PublicHttp): WikiClient {
  const client: WikiClient = {
      async getWikis(params?: GetWikisParams): Promise<WikiListResponse> {
        try {
          return await http.api
            .get("wiki/v1/wikis", {
              searchParams: {
                ...(params?.page != null && { page: params.page }),
                ...(params?.size != null && { size: params.size }),
              },
            })
            .json<WikiListResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async getWikiPages(wikiId: string, parentPageId?: string): Promise<WikiPagesResponse> {
        try {
          return await http.api
            .get(apiPath`wiki/v1/wikis/${wikiId}/pages`, {
              searchParams: {
                ...(parentPageId && { parentPageId }),
              },
            })
            .json<WikiPagesResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async getWikiPage(wikiId: string, pageId: string): Promise<WikiPageResponse> {
        try {
          return await http.api
            .get(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}`)
            .json<WikiPageResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      // wikiId 없이 페이지 ID 만으로 조회하는 공식 경로다. 응답의 `wikiId` 로 나머지 경로를 쓴다.
      async getWikiPageStandalone(pageId: string): Promise<WikiPageResponse> {
        try {
          return await http.api
            .get(apiPath`wiki/v1/pages/${pageId}`)
            .json<WikiPageResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      // `parentPageId` 는 선택처럼 보이지만 없거나 빈 문자열이면 400 이다. 호출부는 home 페이지 ID 로 채운다.
      // 본문 필드 이름은 업무와 같이 `subject` 다. CLI 옵션 이름은 `--title` 이다.
      async createWikiPage(wikiId: string, body: CreateWikiPageRequest): Promise<CreateWikiPageResponse> {
        try {
          return await http.api
            .post(apiPath`wiki/v1/wikis/${wikiId}/pages`, { json: body })
            .json<CreateWikiPageResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      // 수정 경로는 셋이다. 제목+본문은 `pages/{id}`, 제목만은 `/title`, 본문만은 `/content`.
      // 한 PUT 에 일부만 실었을 때 서버가 받는지는 불확실해 전용 경로를 쓴다.
      // PUT 에 `parentPageId`·`parentId`·`movePageId` 를 실으면 `isSuccessful: true` 인데 부모는 바뀌지 않는다.
      async updateWikiPage(wikiId: string, pageId: string, body: UpdateWikiPageRequest): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .put(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}`, { json: body })
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async updateWikiPageTitle(
        wikiId: string,
        pageId: string,
        body: UpdateWikiPageTitleRequest,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .put(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/title`, { json: body })
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async updateWikiPageContent(
        wikiId: string,
        pageId: string,
        body: UpdateWikiPageContentRequest,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .put(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/content`, { json: body })
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      // Dooray 공식 API 문서에 있는 endpoint 다.
      // 실측: 응답은 `{"header":{"isSuccessful":true,"resultCode":0},"result":null}` 이고 목록에서 사라진다(3건 반복).
      // 하위 페이지가 있는 페이지를 지우면 하위는 지운 페이지의 부모 아래로 재부착되어 orphan 이 생기지 않는다.
      // 그래서 하위를 미리 조회하거나 막지 않고 `--recursive` 도 두지 않는다.
      // 완전 삭제인지 휴지통 이동인지는 확인하지 않았다.
      async deleteWikiPage(wikiId: string, pageId: string): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .delete(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}`)
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      // 공식 경로다. 웹 앱 내부의 `/v2/wapi/.../move` 는 host 와 인증이 달라 쓰지 않는다.
      // `targetParentPageId` 는 필수, `targetWikiId` 는 선택(위키 간 이동), `withChildren` 은 기본 참이다.
      // `beforePageId` 는 그 페이지 바로 뒤에 두고, `null` 이면 정렬을 바꾸지 않으며 `0` 이면 맨 앞이다.
      // 맨 앞 이동(`0`)은 공식 문서에만 기대며 서버 동작을 실측하지 않았다.
      async moveWikiPage(
        wikiId: string,
        pageId: string,
        body: MoveWikiPageRequest,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .post(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/move`, { json: body })
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async uploadWikiPageFile(
        wikiId: string,
        pageId: string,
        filePath: string,
        type: WikiPageFileType,
      ): Promise<UploadWikiPageFileResponse> {
        try {
          const fileName = basename(filePath);
          const fileBuffer = await readFile(filePath);

          // `type`(general | inline_image)을 `file` 보다 먼저 append 한다. 공식 문서: 「form-data 필드 순서가
          // 중요합니다. 반드시 type 필드를 먼저 보내고, 그 다음에 file 필드를 보내야 정상 동작합니다.」
          // `type` 은 필수라 생략하지 않는다. 307 뒤의 두 번째 요청도 같은 순서로 새로 만든다.
          // 순서는 여기서 지키고 호출자에게 맡기지 않는다.
          const buildFormData = (): FormData => {
            const fd = new FormData();
            fd.append("type", type);
            fd.append("file", uploadBlob(fileBuffer, fileName), fileName);
            return fd;
          };

          const url = http.url(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/files`);
          const res = await fetch(url, {
            method: "POST",
            headers: { Authorization: http.authHeader },
            body: buildFormData(),
            redirect: "manual",
          });

          if (res.status === 307) {
            // 재시도 시에도 FormData 새로 빌드 (type → file 순서 보장)
            const uploadRes = await http.requestFileServer(res.headers.get("location"), "위키 파일 업로드", {
              method: "POST",
              body: buildFormData(),
            });
            return await uploadRes.json() as UploadWikiPageFileResponse;
          }

          if (!res.ok) {
            throw new DoorayCliError(`위키 파일 업로드 실패 (${res.status})`, fileStatusExitCode(res.status));
          }
          return await res.json() as UploadWikiPageFileResponse;
        } catch (e) {
          if (e instanceof DoorayCliError) throw e;
          throw await toDoorayCliError(e);
        }
      },

      async downloadWikiPageFile(
        wikiId: string,
        pageId: string,
        fileId: string,
        knownName?: string,
      ): Promise<{ buffer: ArrayBuffer; fileName: string }> {
        try {
          const res = await http.api
            .get(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/files/${fileId}`, {
              redirect: "manual",
              throwHttpErrors: false,
            });
          const fileRes = await http.followDownloadRedirect(res, "위키 파일 다운로드");

          const disposition = fileRes.headers.get("content-disposition");
          let fileName = parseContentDispositionFileName(disposition);
          if (!fileName) {
            let listName = knownName;
            if (!listName) {
              const page = await client.getWikiPage(wikiId, pageId).catch(() => null);
              const files = [...(page?.result.files ?? []), ...(page?.result.images ?? [])];
              listName = files.find((f) => f.id === fileId)?.name;
            }
            fileName = fallbackFileName(fileId, listName, disposition);
          }

          const buffer = await fileRes.arrayBuffer();
          return { buffer, fileName };
        } catch (e) {
          if (e instanceof DoorayCliError) throw e;
          throw await toDoorayCliError(e);
        }
      },

      async deleteWikiPageFile(
        wikiId: string,
        pageId: string,
        fileId: string,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .delete(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/files/${fileId}`)
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async getWikiPageComments(
        wikiId: string,
        pageId: string,
        params?: { page?: number; size?: number },
      ): Promise<WikiCommentListResponse> {
        try {
          return await http.api
            .get(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/comments`, {
              searchParams: {
                ...(params?.page !== undefined && { page: params.page }),
                ...(params?.size !== undefined && { size: params.size }),
              },
            })
            .json<WikiCommentListResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async getWikiPageComment(
        wikiId: string,
        pageId: string,
        commentId: string,
      ): Promise<WikiCommentDetailResponse> {
        try {
          return await http.api
            .get(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/comments/${commentId}`)
            .json<WikiCommentDetailResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async addWikiPageComment(
        wikiId: string,
        pageId: string,
        body: CreateWikiCommentRequest,
      ): Promise<CreateWikiCommentApiResponse> {
        try {
          return await http.api
            .post(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/comments`, { json: body })
            .json<CreateWikiCommentApiResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async updateWikiPageComment(
        wikiId: string,
        pageId: string,
        commentId: string,
        body: UpdateWikiCommentRequest,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .put(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/comments/${commentId}`, { json: body })
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },

      async deleteWikiPageComment(
        wikiId: string,
        pageId: string,
        commentId: string,
      ): Promise<DoorayApiUnitResponse> {
        try {
          return await http.api
            .delete(apiPath`wiki/v1/wikis/${wikiId}/pages/${pageId}/comments/${commentId}`)
            .json<DoorayApiUnitResponse>();
        } catch (e) {
          throw await toDoorayCliError(e);
        }
      },
  };
  return client;
}
