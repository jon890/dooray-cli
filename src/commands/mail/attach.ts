import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";

export interface MailAttachment {
  path: string;
  filename: string;
  size: number;
}

/**
 * `--attach` 로 받은 경로를 발송 전에 모두 확인한다. `mail reply` 는 원본 조회 전에 부른다.
 * 발송은 되돌릴 수 없고, 첨부가 빠진 메일은 받는 쪽에서 바로잡을 수 없다.
 * 그래서 일부만 붙이는 경로 없이, 하나라도 일반 파일이 아니면 아무것도 보내지 않고 중단한다.
 * 첨부 이름은 경로의 basename 이고 인코딩은 nodemailer 기본을 따른다.
 *
 * 크기 상한은 두지 않는다. SMTP 경로의 Dooray 첨부 한도는 공식 API 문서에 없고 도움말에서도 확인하지 못했다.
 * 확인하지 못한 값을 코드에 박으면 한도가 바뀔 때 CLI 가 정상 발송을 막는다.
 * 한도를 넘으면 SMTP 서버가 거부하고 `api/mail/errors.ts` 가 그 오류를 알린다.
 */
export async function resolveMailAttachments(
  paths: string[] | undefined,
): Promise<MailAttachment[]> {
  const result: MailAttachment[] = [];
  for (const path of paths ?? []) {
    const info = await stat(path).catch(() => null);
    if (!info) {
      throw new DoorayCliError(`첨부 파일을 찾을 수 없습니다: ${path}`, EXIT_PARAM_ERROR);
    }
    if (!info.isFile()) {
      throw new DoorayCliError(`첨부는 일반 파일이어야 합니다: ${path}`, EXIT_PARAM_ERROR);
    }
    result.push({ path, filename: basename(path), size: info.size });
  }
  return result;
}
