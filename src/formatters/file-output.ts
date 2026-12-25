/**
 * 파일 명령의 `--json`·`--quiet` 출력 모양이다.
 * `post file` 과 `wiki page file` 은 같은 모양을 낸다. 자동화가 같은 코드로 읽게 하려는 것이라 한쪽만 바꾸지 않는다.
 *
 * - upload: `--json` 은 서버 응답 `result` 원형, `--quiet` 은 id (각 upload 명령이 직접 낸다).
 *   위키 `inline_image` 업로드만 `markdownSnippet` 을 더한다
 * - download: `{ outputPath, fileName, size }`. 바이트를 저장하는 명령이라 서버 응답 원형은 뜻이 없다
 * - download-all: `{ count, succeeded: [{path, fileName}], failed: [{fileId, error}] }`.
 *   하나라도 실패하면 종료 코드 1 이고, 부분 실패용 종료 코드를 따로 두지 않는다. `--quiet` 은 성공 path 를 한 줄씩 낸다
 * - delete: `{ fileId, status: "deleted" }`, `--quiet` 은 식별자
 *
 * `--json` 과 `--quiet` 을 함께 주면 `--json` 이 이긴다.
 */
import { printJson } from "./table.js";
import type { OutputOptions } from "./table.js";

export interface DownloadResult {
  outputPath: string;
  fileName: string;
  size: number;
}

export interface DownloadAllSucceeded {
  path: string;
  fileName: string;
}

export interface DownloadAllFailed {
  fileId: string;
  error: string;
}

export interface DownloadAllResult {
  count: number;
  succeeded: DownloadAllSucceeded[];
  failed: DownloadAllFailed[];
}

export interface DeleteResult {
  id: string;
  // --json 출력의 id 필드명. 기본 "fileId" (file 명령군의 키)
  jsonKey?: string;
  // plain 모드 전체 문장 override (예: "이/가" 조사 차이 대응). 기본 "파일(${id})이 삭제되었습니다."
  message?: string;
}

export function emitDownloadResult(
  globalOpts: OutputOptions,
  result: DownloadResult,
): void {
  if (globalOpts.json) {
    printJson(result);
  } else {
    process.stdout.write(`${result.outputPath}\n`);
  }
}

export function emitDownloadAllResult(
  globalOpts: OutputOptions,
  data: DownloadAllResult,
): void {
  if (globalOpts.json) {
    printJson(data);
  } else if (globalOpts.quiet) {
    for (const s of data.succeeded) {
      process.stdout.write(`${s.path}\n`);
    }
    if (data.failed.length > 0) {
      process.stderr.write(`${data.failed.length} failed\n`);
    }
  } else {
    process.stdout.write(`\n완료: ${data.succeeded.length}/${data.count}\n`);
  }
}

export function emitDeleteResult(
  globalOpts: OutputOptions,
  result: DeleteResult,
): void {
  const jsonKey = result.jsonKey ?? "fileId";
  const message = result.message ?? `파일(${result.id})이 삭제되었습니다.`;
  if (globalOpts.json) {
    printJson({ [jsonKey]: result.id, status: "deleted" });
  } else if (globalOpts.quiet) {
    process.stdout.write(`${result.id}\n`);
  } else {
    process.stdout.write(`${message}\n`);
  }
}
