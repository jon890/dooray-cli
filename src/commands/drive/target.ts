/** 명령에서 대상 해석기의 경고를 출력하고, 폴더 명령의 최상위를 찾는다. */
import type { DoorayClient } from "@/api/dooray-client.js";
import { resolveDriveTarget, type DriveTargetInput } from "@/resolvers/drive-target.js";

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
