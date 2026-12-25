/** API 키로 드라이브를 찾고 공개 API의 파일 서버에서 전송한다. */
import { apiPath } from "@/api/api-path.js";
import type { DoorayApiResponse } from "@/api/common/types.js";
import { parseJsonPreservingLargeIntegers } from "@/api/json-large-integer.js";
import type { Project } from "@/api/project/types.js";
import { assertPublicApiSuccess, fileStatusExitCode, PublicApiResultError, type PublicHttp } from "@/api/public/http.js";
import { normalizeDoorayMessage } from "@/utils/dooray-message.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_AUTH_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { collectDriveFiles, DriveDuplicateError, DriveForbiddenError, driveNotFound, driveUploadForm, sharedLinkReadError } from "./shared.js";
import { DRIVE_SHARE_WEB_ONLY_MESSAGE, type DriveClient, type DriveFile, type DriveSharedLink, type DriveUploadResult, type DriveVersionResult } from "./types.js";

type FileList = DoorayApiResponse<DriveFile[]> & { totalCount: number };
type DriveSummary = { id: string; type: string };
// 권한 거절: HTTP 200 본문의 결과 코드. -15400204 는 공유받은 폴더에 권한 없는 작업을 할 때 나왔다(2026-12-07).
const FORBIDDEN_RESULT_CODES = new Set([-15700100, -15400204]);

async function readEnvelope<T extends DoorayApiResponse<unknown>>(response: Response): Promise<T> {
  const body = parseJsonPreservingLargeIntegers(await response.text()) as T;
  try {
    assertPublicApiSuccess(body?.header);
  } catch (error) {
    if (error instanceof PublicApiResultError && FORBIDDEN_RESULT_CODES.has(error.resultCode)) {
      throw new DriveForbiddenError(error.message);
    }
    throw error;
  }
  return body;
}

async function rejectBadStatus(response: Response, label: string, meta = false): Promise<void> {
  if (response.ok) return;
  if (response.status === 404) throw driveNotFound();
  if (meta && response.status === 500) throw driveNotFound("드라이브에서 파일을 찾을 수 없거나 서버 오류가 발생했습니다.");

  const body = await response.json().catch(() => null);
  const message = body?.header?.resultMessage;
  const detail = typeof message === "string" ? `: ${normalizeDoorayMessage(message)}` : "";
  if (response.status === 403) throw new DriveForbiddenError(`${label} 실패 (403)${detail}`);
  const code = response.status === 401 ? EXIT_AUTH_ERROR : fileStatusExitCode(response.status);
  throw new DoorayCliError(`${label} 실패 (${response.status})${detail}`, code);
}

async function readResult<T>(response: Response, label: string, meta = false): Promise<T> {
  await rejectBadStatus(response, label, meta);
  return (await readEnvelope<DoorayApiResponse<T>>(response)).result;
}

async function uploadResult<T extends DriveUploadResult>(
  http: PublicHttp,
  initial: Response,
  method: "POST" | "PUT",
  form: FormData,
): Promise<T> {
  const response = initial.status === 307
    ? await http.requestFileServer(initial.headers.get("location"), "파일 업로드", { method, body: form }, undefined, [401, 403, 404, 409])
    : initial;
  if (response.status === 409) throw new DriveDuplicateError();
  const result = await readResult<T>(response, "파일 업로드");
  return { ...result, id: String(result.id) };
}

async function listPage(http: PublicHttp, driveId: string, parentId: string, page: number, size: number) {
  const response = await http.api.get(apiPath`drive/v1/drives/${driveId}/files`, {
    searchParams: { parentId, page, size }, throwHttpErrors: false,
  });
  await rejectBadStatus(response, "드라이브 목록 조회");
  const { result, totalCount } = await readEnvelope<FileList>(response);
  return { files: result, totalCount };
}

function toSharedLink(link: DriveSharedLink): DriveSharedLink {
  const result: DriveSharedLink = { ...link, id: String(link.id) };
  if (link.creator?.organizationMemberId != null) result.creator = { organizationMemberId: String(link.creator.organizationMemberId) };
  return result;
}

async function getSharedLink(http: PublicHttp, driveId: string, fileId: string, id: string): Promise<DriveSharedLink> {
  const response = await http.api.get(apiPath`drive/v1/drives/${driveId}/files/${fileId}/shared-links/${id}`, { throwHttpErrors: false });
  return toSharedLink(await readResult<DriveSharedLink>(response, "공유 링크 조회"));
}

export function createDrivePublic(http: PublicHttp): DriveClient {
  return {
    async getDriveByProject(projectId) {
      const response = await http.api.get(apiPath`project/v1/projects/${projectId}`, { throwHttpErrors: false });
      const { drive } = await readResult<Project>(response, "프로젝트 드라이브 조회");
      if (!drive?.id) throw driveNotFound("프로젝트의 드라이브를 찾을 수 없습니다.");
      return String(drive.id);
    },
    async getPrivateDrive() {
      const response = await http.api.get("drive/v1/drives", { searchParams: { type: "private" }, throwHttpErrors: false });
      const drives = await readResult<DriveSummary[]>(response, "개인 드라이브 조회");
      const drive = drives.find(({ type }) => type === "private");
      if (!drive?.id) throw driveNotFound("개인 드라이브를 찾을 수 없습니다.");
      return String(drive.id);
    },
    async getRootFolder(driveId) {
      const response = await http.api.get(apiPath`drive/v1/drives/${driveId}/files`, {
        searchParams: { type: "folder", subTypes: "root,trash" },
        throwHttpErrors: false,
      });
      const files = await readResult<DriveFile[]>(response, "최상위 폴더 조회");
      const root = files.find(({ subType }) => subType === "root");
      if (!root?.id) throw driveNotFound("드라이브의 최상위 폴더를 찾을 수 없습니다.");
      return String(root.id);
    },
    async getDriveFileMeta(fileId, driveId) {
      const response = driveId
        ? await http.api.get(apiPath`drive/v1/drives/${driveId}/files/${fileId}`, {
          searchParams: { media: "meta" }, retry: 0, throwHttpErrors: false,
        })
        : await http.api.get(apiPath`drive/v1/files/${fileId}`, {
          searchParams: { media: "meta" }, retry: 0, throwHttpErrors: false,
        });
      return readResult<DriveFile>(response, "파일 정보 조회", true);
    },
    listDriveFiles(driveId, parentId) {
      return collectDriveFiles((page, size) => listPage(http, driveId, parentId, page, size));
    },
    async countDriveChildren(driveId, parentId) {
      return (await listPage(http, driveId, parentId, 0, 1)).totalCount;
    },
    async createDriveFolder(driveId, parentId, name) {
      const response = await http.api.post(apiPath`drive/v1/drives/${driveId}/files/${parentId}/create-folder`, {
        json: { name }, throwHttpErrors: false,
      });
      if (response.status === 409) throw new DriveDuplicateError();
      const { id } = await readResult<{ id: string }>(response, "폴더 생성");
      return { id: String(id) };
    },
    async moveDriveFile(driveId, fileId, destinationFileId) {
      const response = await http.api.post(apiPath`drive/v1/drives/${driveId}/files/${fileId}/move`, {
        json: { destinationFileId }, throwHttpErrors: false,
      });
      await readResult(response, "파일 이동");
    },
    async deleteDriveFile(driveId, fileId) {
      const response = await http.api.delete(apiPath`drive/v1/drives/${driveId}/files/${fileId}`, {
        retry: 0, throwHttpErrors: false,
      });
      await readResult(response, "영구 삭제");
    },
    async uploadDriveFile(driveId, parentId, filePath) {
      const form = await driveUploadForm(filePath);
      const url = new URL(http.url(apiPath`drive/v1/drives/${driveId}/files`));
      url.searchParams.set("parentId", parentId);
      const response = await fetch(url, {
        method: "POST", headers: { Authorization: http.authHeader }, body: form, redirect: "manual",
      });
      return uploadResult(http, response, "POST", form);
    },
    async uploadDriveFileVersion(driveId, fileId, filePath) {
      const form = await driveUploadForm(filePath);
      const url = http.url(apiPath`drive/v1/drives/${driveId}/files/${fileId}?media=raw`);
      const response = await fetch(url, {
        method: "PUT", headers: { Authorization: http.authHeader }, body: form, redirect: "manual",
      });
      return uploadResult<DriveVersionResult>(http, response, "PUT", form);
    },
    async downloadDriveFile(driveId, fileId) {
      const initial = await http.api.get(apiPath`drive/v1/drives/${driveId}/files/${fileId}`, {
        searchParams: { media: "raw" }, redirect: "manual", throwHttpErrors: false,
      });
      if (initial.status >= 400) await rejectBadStatus(initial, "파일 다운로드");
      if (initial.ok && /\bjson\b/i.test(initial.headers.get("content-type") ?? "")) {
        await readEnvelope(initial);
        throw new DoorayCliError("파일 다운로드 응답에 파일 서버 주소가 없습니다.", EXIT_API_ERROR);
      }
      const response = await http.followDownloadRedirect(initial, "파일 다운로드", undefined, [401, 403, 404]);
      await rejectBadStatus(response, "파일 다운로드");
      return response;
    },
    async createDriveSharedLink(driveId, fileId, input) {
      const response = await http.api.post(apiPath`drive/v1/drives/${driveId}/files/${fileId}/shared-links`, {
        json: input, retry: 0, throwHttpErrors: false,
      });
      // 공식 생성 응답은 id 만 준다(2026-12-12 공식 문서). 주소와 만료는 단건 조회로 채운다.
      const id = String((await readResult<{ id: string }>(response, "공유 링크 생성")).id);
      try {
        return await getSharedLink(http, driveId, fileId, id);
      } catch (error) {
        throw sharedLinkReadError(id, error);
      }
    },
    async listDriveSharedLinks(driveId, fileId, valid) {
      const response = await http.api.get(apiPath`drive/v1/drives/${driveId}/files/${fileId}/shared-links`, {
        searchParams: { valid }, throwHttpErrors: false,
      });
      const links = await readResult<DriveSharedLink[]>(response, "공유 링크 목록 조회");
      // 공식 목록 원소에는 만료 시각이 없다(2026-12-12 실측, 공식 문서와 같다). 단건 조회로 채운다.
      return Promise.all(links.map(({ id }) => getSharedLink(http, driveId, fileId, String(id))));
    },
    async deleteDriveSharedLink(driveId, fileId, linkId) {
      const response = await http.api.delete(apiPath`drive/v1/drives/${driveId}/files/${fileId}/shared-links/${linkId}`, {
        retry: 0, throwHttpErrors: false,
      });
      await readResult(response, "공유 링크 삭제");
    },
    // 공식 API 에 사람별 공유 경로가 없고, 공개 API 방식의 비공식 쓰기는 `CLAUDE.md` 의 정책이 막는다.
    async getDriveFileShares() {
      throw new DoorayCliError(DRIVE_SHARE_WEB_ONLY_MESSAGE, EXIT_PARAM_ERROR);
    },
    async updateDriveFileShares() {
      throw new DoorayCliError(DRIVE_SHARE_WEB_ONLY_MESSAGE, EXIT_PARAM_ERROR);
    },
    async getDriveMemberIds() {
      throw new DoorayCliError(DRIVE_SHARE_WEB_ONLY_MESSAGE, EXIT_PARAM_ERROR);
    },
  };
}
