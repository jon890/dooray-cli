/** 웹 세션으로 드라이브를 다루고 파일 응답을 공개 API 모양으로 맞춘다. */
import { apiPath } from "@/api/api-path.js";
import type { WebContext } from "@/api/web/context.js";
import { count, identifier, invalidResponse, row, rows, text } from "@/api/web/convert.js";
import { WebApiResultError, WebSessionExpiredError } from "@/api/web/http.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_AUTH_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { collectDriveFiles, DriveDuplicateError, DriveForbiddenError, driveNotFound, driveUploadForm } from "./shared.js";
import type { DriveClient, DriveFile, DriveFileShares, DriveShareEntry } from "./types.js";

function toPublicDate(value: unknown): string | null {
  if (value === null) return null;
  const time = Date.parse(text(value));
  if (!Number.isFinite(time)) return invalidResponse();
  return new Date(time).toISOString();
}

function toDriveFile(value: unknown): DriveFile {
  const source = row(value);
  const type = source.type;
  if (type !== "file" && type !== "folder") return invalidResponse();
  const fields = ["version", "revision", "subType", "mimeType", "size", "hasFolders", "annotations"];
  const file: DriveFile = {
    ...Object.fromEntries(fields.filter((key) => key in source).map((key) => [key, source[key]])),
    id: identifier(source.id),
    name: text(source.name),
    type,
  };
  if (source.driveId != null) file.driveId = identifier(source.driveId);
  if ("createdAt" in source) file.createdAt = toPublicDate(source.createdAt);
  if ("updatedAt" in source) file.updatedAt = toPublicDate(source.updatedAt);
  if (source.createOrganizationMemberId != null) {
    file.creator = { organizationMemberId: identifier(source.createOrganizationMemberId) };
  }
  if (source.lastUpdateOrganizationMemberId != null) {
    file.lastUpdater = { organizationMemberId: identifier(source.lastUpdateOrganizationMemberId) };
  }
  if ("parentFile" in source) {
    file.parentFile = source.parentFile === null ? null : { ...row(source.parentFile) };
    if (file.parentFile?.id != null) file.parentFile.id = identifier(file.parentFile.id);
  }
  return file;
}

function shareEntries(value: unknown): DriveShareEntry[] {
  if (value == null) return [];
  if (!Array.isArray(value)) return invalidResponse();
  return value.map((entry) => {
    const source = row(entry);
    if (source.member == null) return { ...source };
    const member = row(source.member);
    return { ...source, member: { ...member, organizationMemberId: identifier(member.organizationMemberId) } };
  });
}

function toDriveFileShares(result: unknown): DriveFileShares {
  const { content, references } = row(result);
  const source = row(content);
  const type = source.type;
  if (type !== "file" && type !== "folder") return invalidResponse();
  const users = source.users == null ? {} : row(source.users);
  const permissions = source.me == null ? undefined : row(source.me).permissions;
  const memberMap = references == null ? {} : row(row(references).organizationMemberMap ?? {});
  const members: DriveFileShares["members"] = {};
  for (const value of Object.values(memberMap)) {
    const member = row(value);
    const id = member.organizationMemberId ?? member.id;
    if (id == null) continue;
    const email = member.emailAddress ?? member.externalEmailAddress;
    members[identifier(id)] = { name: typeof member.name === "string" ? member.name : "", ...(typeof email === "string" && email ? { email } : {}) };
  }
  return {
    type,
    users: { to: shareEntries(users.to), cc: shareEntries(users.cc) },
    canShare: Array.isArray(permissions) && permissions.includes("share"),
    members,
  };
}

async function driveRequest<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof WebApiResultError) {
      // -15400204 는 공유받은 폴더에 권한 없는 작업(업로드)을 할 때 나왔다(2026-12-07).
      if (error.resultCode === -700100 || error.resultCode === -15400204) throw new DriveForbiddenError(error.message);
      if (error.status === 404 || error.resultCode === -100201) throw driveNotFound();
      if (error.resultCode === -15100202 || error.resultCode === -100202) throw new DriveDuplicateError();
    }
    // HTTP 403 은 WebHttp 가 결과 코드 없이 권한 오류로 먼저 바꾼다. 세션 만료는 그대로 둔다.
    if (error instanceof DoorayCliError && error.exitCode === EXIT_AUTH_ERROR && !(error instanceof WebSessionExpiredError)) {
      throw new DriveForbiddenError(error.message);
    }
    throw error;
  }
}

async function listPage(http: WebContext["http"], driveId: string, parentId: string, page: number, size: number) {
  const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files`, {
    searchParams: { parentId, page, size },
  }));
  return row(result);
}

export function createDriveWeb({ http }: WebContext): DriveClient {
  return {
    async getDriveByProject(projectId) {
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${projectId}`));
      const drive = row(result).content;
      if (drive == null) throw driveNotFound("프로젝트의 드라이브를 찾을 수 없습니다.");
      return identifier(row(drive).id);
    },
    async getPrivateDrive() {
      const { result } = await driveRequest(http.request("v2/wapi/drives"));
      const drives = rows(Array.isArray(result) ? result : row(result).contents);
      const drive = drives.find(({ type }) => type === "private");
      if (!drive) throw driveNotFound("개인 드라이브를 찾을 수 없습니다.");
      return identifier(drive.id);
    },
    async getRootFolder(driveId) {
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files`, {
        searchParams: { type: "folder", subTypes: "root" },
      }));
      const root = rows(row(result).contents).find(({ subType }) => subType === "root");
      if (!root) throw driveNotFound("드라이브의 최상위 폴더를 찾을 수 없습니다.");
      return identifier(root.id);
    },
    async getDriveFileMeta(fileId, driveId) {
      if (!driveId) {
        throw new DoorayCliError("웹 방식에서는 프로젝트, 드라이브 링크 또는 --private 로 드라이브를 지정하세요.", EXIT_PARAM_ERROR);
      }
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${fileId}`));
      return toDriveFile(row(result).content);
    },
    async listDriveFiles(driveId, parentId) {
      return collectDriveFiles(async (page, size) => {
        const { contents, totalCount } = await listPage(http, driveId, parentId, page, size);
        return { files: rows(contents).map(toDriveFile), totalCount: count(totalCount) };
      });
    },
    async countDriveChildren(driveId, parentId) {
      return count((await listPage(http, driveId, parentId, 0, 1)).totalCount);
    },
    async createDriveFolder(driveId, parentId, name) {
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${parentId}/create-folder`, {
        method: "POST", json: { name },
      }));
      return { id: identifier(row(row(result).content).id) };
    },
    async moveDriveFile(driveId, fileId, destinationFileId) {
      await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${fileId}/move`, {
        method: "POST", json: { destinationFileId },
      }));
    },
    async deleteDriveFile(driveId, fileId) {
      await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${fileId}`, {
        method: "DELETE", retry: 0,
      }));
    },
    async uploadDriveFile(driveId, parentId, filePath) {
      const form = await driveUploadForm(filePath);
      const { result } = await driveRequest(http.upload(apiPath`drive/v1/uploads/${driveId}`, form, {
        searchParams: { parentId },
      }));
      return toDriveFile(row(result).content);
    },
    async uploadDriveFileVersion(driveId, fileId, filePath) {
      const form = await driveUploadForm(filePath);
      const { result } = await driveRequest(http.upload(apiPath`drive/v1/uploads/${driveId}/${fileId}/update`, form));
      const { id, version } = row(row(result).content);
      return { id: identifier(id), version: count(version) };
    },
    downloadDriveFile(driveId, fileId) {
      return driveRequest(http.requestBytes(apiPath`drive/v1/downloads/${driveId}/${fileId}`));
    },
    async getDriveFileShares(driveId, fileId) {
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${fileId}`));
      return toDriveFileShares(result);
    },
    async updateDriveFileShares(driveId, fileId, users) {
      // 웹 공유 창도 두 목록만 담아 같은 경로로 저장한다. 다른 필드는 보내지 않는다.
      // 저장 응답의 result 모양은 쓰지 않으므로 없어도 받는다. 저장 뒤 상태는 호출자가 다시 조회한다.
      await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}/files/${fileId}`, {
        method: "PUT", json: { users }, retry: 0,
      }, { resultOptional: true }));
    },
    async getDriveMemberIds(driveId) {
      const { result } = await driveRequest(http.request(apiPath`v2/wapi/drives/${driveId}`));
      const drive = row(result).content;
      if (drive == null) throw driveNotFound();
      return rows(row(drive).members ?? []).map(({ organizationMemberId }) => identifier(organizationMemberId));
    },
  };
}
