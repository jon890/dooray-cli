/** 공개·웹 드라이브 구현이 공유하는 페이지 수집, multipart 본문과 오류다. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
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

export function driveNotFound(message = "드라이브에서 대상을 찾을 수 없습니다."): DoorayCliError {
  return new DoorayCliError(message, EXIT_API_ERROR);
}
