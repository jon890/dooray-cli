/** 공개·웹 드라이브 구현이 공유하는 페이지 수집, multipart 본문과 오류다. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_AUTH_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { uploadBlob } from "@/utils/upload-blob.js";
import type { DriveFile } from "./types.js";

export interface DriveFilePage {
  files: DriveFile[];
  totalCount: number;
}

export async function collectDriveFiles(fetchPage: (page: number, size: number) => Promise<DriveFilePage>): Promise<DriveFile[]> {
  const all: DriveFile[] = [];
  for (let page = 0; ; page++) {
    const { files, totalCount } = await fetchPage(page, 100);
    all.push(...files);
    if (files.length === 0 || all.length >= totalCount) return all;
  }
}

export async function driveUploadForm(filePath: string): Promise<FormData> {
  const name = basename(filePath);
  const form = new FormData();
  form.append("file", uploadBlob(await readFile(filePath), name), name);
  return form;
}

export class DriveDuplicateError extends DoorayCliError {
  constructor() { super("같은 이름의 항목이 있어 서버가 요청을 거절했습니다.", EXIT_PARAM_ERROR); }
}

export const DRIVE_FORBIDDEN_HINT =
  "이 폴더나 파일에 대한 권한이 없습니다. 공유받은 권한에 이 작업(업로드 등)이 없거나 프로젝트 멤버가 아닐 수 있습니다.";

/** 서버가 권한으로 거절한 드라이브 요청이다. `detail` 은 서버가 준 원래 문구다. */
export class DriveForbiddenError extends DoorayCliError {
  constructor(readonly detail: string, hint = DRIVE_FORBIDDEN_HINT) {
    super(`${detail}\n${hint}`, EXIT_AUTH_ERROR);
  }
}

export function driveNotFound(message = "드라이브에서 대상을 찾을 수 없습니다."): DoorayCliError {
  return new DoorayCliError(message, EXIT_API_ERROR);
}

/** 링크는 만들었고 그 뒤 조회가 실패했음을 알린다. 링크 id 를 남겨 사용자가 지울 수 있게 한다. */
export function sharedLinkReadError(id: string | undefined, error: unknown): DoorayCliError {
  const detail = error instanceof Error ? error.message : String(error);
  const code = error instanceof DoorayCliError ? error.exitCode : EXIT_API_ERROR;
  const link = id ? `공유 링크(${id})` : "공유 링크";
  return new DoorayCliError(`${link}는 만들었고 링크 정보를 읽지 못했습니다: ${detail}`, code, { cause: error });
}
