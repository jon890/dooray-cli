/** 프로젝트 코드, 개인 드라이브 옵션, 웹 링크(공유받은 폴더 주소 포함)를 드라이브와 폴더 ID로 푼다. */
import { DriveForbiddenError } from "@/api/drive/shared.js";
import type { DriveClient } from "@/api/drive/types.js";
import type { ProjectClient } from "@/api/project/types.js";
import { isLikelyDoorayUrl, parseDoorayDriveUrl } from "@/utils/dooray-url.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { resolveProject } from "./project.js";

export interface DriveTargetInput {
  target?: string;
  folder?: string;
  private?: boolean;
  web?: boolean;
}

const SHARED_FOLDER_HINT =
  "프로젝트 드라이브를 찾을 권한이 없습니다. 프로젝트 멤버가 아니고 폴더를 공유받았다면, 웹의 공유 폴더 목록에서 그 폴더를 열어 driveId 가 담긴 화면 주소를 넘겨 주세요.";

/** 프로젝트로 드라이브를 찾는다. 권한 거절이면 공유 폴더 화면 주소를 쓰라고 알린다. */
async function driveOfProject(client: DriveClient, projectId: string): Promise<string> {
  try {
    return await client.getDriveByProject(projectId);
  } catch (error) {
    if (error instanceof DriveForbiddenError) throw new DriveForbiddenError(error.detail, SHARED_FOLDER_HINT);
    throw error;
  }
}

export async function resolveDriveTarget(
  client: ProjectClient & DriveClient,
  input: DriveTargetInput,
): Promise<{ driveId: string; folderId?: string; ignored: string[] }> {
  const { target, folder, private: personal, web } = input;
  const link = target ? parseDoorayDriveUrl(target) : null;
  if (link) {
    const ignored: string[] = [];
    if (folder !== undefined) ignored.push("--folder");
    if (personal) ignored.push("--private");
    const driveId = "driveId" in link ? link.driveId : await driveOfProject(client, link.projectId);
    return { driveId, folderId: link.folderId, ignored };
  }
  if (target && isLikelyDoorayUrl(target)) {
    throw new DoorayCliError("드라이브 링크 형식이 올바르지 않습니다. 드라이브 화면 주소를 복사해 주세요.", EXIT_PARAM_ERROR);
  }
  if (target && personal) {
    throw new DoorayCliError("프로젝트 코드와 --private 는 함께 쓸 수 없습니다.", EXIT_PARAM_ERROR);
  }
  if (!target && !personal) {
    throw new DoorayCliError("프로젝트 코드, 드라이브 링크 또는 --private 로 드라이브를 지정하세요.", EXIT_PARAM_ERROR);
  }
  const driveId = target
    ? await driveOfProject(client, await resolveProject(client, target, { useCache: !web }))
    : await client.getPrivateDrive();
  return { driveId, folderId: folder, ignored: [] };
}
