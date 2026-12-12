/** 명령에서 대상 해석기의 경고를 출력하고, 폴더 명령의 최상위를 찾는다. */
import { createClient, type DoorayClient } from "@/api/dooray-client.js";
import { getConfigOrThrow } from "@/config/store.js";
import { resolveDriveTarget, type DriveTargetInput } from "@/resolvers/drive-target.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

/** `[target] <fileId>` 꼴의 두 인자를 푼다. 인자가 둘이면 첫 인자가 드라이브 지정이다. */
export function driveFileArgs(first: string, second: string | undefined) {
  return second ? { target: first, fileId: second } : { target: undefined, fileId: first };
}

export async function driveTarget(client: DoorayClient, input: DriveTargetInput) {
  const target = await resolveDriveTarget(client, input);
  if (target.ignored.length) {
    process.stderr.write(`경고: 드라이브 링크를 사용하므로 ${target.ignored.join(", ")} 옵션은 무시합니다.\n`);
  }
  return target;
}

export async function driveFolder(client: DoorayClient, input: DriveTargetInput) {
  const { driveId, folderId } = await driveTarget(client, input);
  return { driveId, folderId: folderId ?? await client.getRootFolder(driveId) };
}

export async function driveFile(fileId: string, input: DriveTargetInput, includeParent = false) {
  const config = await getConfigOrThrow();
  const web = config.authMode === "web";
  const hasTarget = input.target || input.private;
  if (web && !hasTarget) {
    throw new DoorayCliError("웹 방식에서는 프로젝트 코드, 드라이브 링크 또는 --private 로 드라이브를 지정하세요.", EXIT_PARAM_ERROR);
  }
  const client = createClient(config);
  const specified = hasTarget ? (await driveTarget(client, { ...input, web })).driveId : undefined;
  const meta = await client.getDriveFileMeta(fileId, specified);
  const driveId = specified ?? meta.driveId;
  if (!driveId) {
    throw new DoorayCliError("파일 정보에 드라이브 ID가 없습니다. 프로젝트 코드, 드라이브 링크 또는 --private 를 지정하세요.", EXIT_API_ERROR);
  }
  // 공개 API의 드라이브 미지정 메타에는 휴지통 여부를 읽을 parentFile이 없다.
  const file = includeParent && !specified ? await client.getDriveFileMeta(fileId, driveId) : meta;
  return { client, driveId, file };
}
