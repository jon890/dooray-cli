import type { Config } from "../../config/types.js";
import { saveToSent } from "@/api/mail/imap.js";

export interface SaveSentOutcome {
  savedToSent: boolean;
  saveSentError?: string;
}

// 발송이 끝난 뒤에 부른다. 저장이 실패해도 재발송하지 않는다.
// stderr 로 다시 보내지 말라는 경고를 내고 종료 코드는 0 이다.
// 발송은 되돌릴 수 없다. 저장 실패를 오류로 끝내면 호출자는 메일이 나갔는지 알 수 없고, 재시도하면 받는 쪽에 두 통 간다.
// 그래서 저장은 발송의 부가 효과로 다루고, 실패는 경고와 `--json` 의 savedToSent, saveSentError 로만 알린다.
export async function saveSentCopy(
  config: Config,
  raw: Buffer,
  enabled: boolean,
): Promise<SaveSentOutcome> {
  if (!enabled) return { savedToSent: false };
  const result = await saveToSent(config, raw);
  if (result.saved) return { savedToSent: true };
  process.stderr.write(
    `경고: 메일은 발송했지만 보낸메일함에 저장하지 못했습니다. 다시 보내지 마세요. (${result.reason})\n`,
  );
  return { savedToSent: false, saveSentError: result.reason };
}
