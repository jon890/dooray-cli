import { DoorayCliError } from "./errors.js";
import { EXIT_PARAM_ERROR } from "./exit-codes.js";

/**
 * 삭제 명령의 공통 확인 정책이다. 업무·위키의 페이지, 댓글, 첨부 파일 삭제, 드라이브의 휴지통 이동·영구 삭제·공유 링크 삭제,
 * 캘린더 일정 삭제에 쓴다. 원격 업무 데이터를 지우지 않는 명령(메일 인증 정보 삭제 등)은 대상이 아니다.
 *
 * - 확인이 기본이고 `-y`/`--yes` 로 생략한다. TTY 확인의 기본값은 아니오이고, 거절하면 삭제 API 를 부르지 않는다.
 * - non-TTY 에서 플래그가 없으면 설정 조회와 식별자 해석을 포함한 API 접근 **전에** 종료 코드 3 으로 끝낸다.
 *   해석 뒤에 멈추면 불필요한 네트워크 요청과 인증·권한 오류가 확인 정책보다 먼저 난다.
 *
 * 명령마다 확인 로직을 따로 두지 않는다. 옵션·종료 코드·호출 순서가 다시 어긋난다.
 */
export type ConfirmDeletion = () => Promise<boolean>;

export async function authorizeDeletion(
  skipConfirmation: boolean,
  isTTY: boolean,
  confirmDeletion: ConfirmDeletion,
): Promise<boolean> {
  if (skipConfirmation) {
    return true;
  }

  if (!isTTY) {
    throw new DoorayCliError(
      "non-TTY 환경에서는 삭제 확인을 진행할 수 없습니다. --yes(-y) 플래그로 다시 실행하세요.",
      EXIT_PARAM_ERROR,
    );
  }

  return confirmDeletion();
}

export async function promptDeletion(message: string): Promise<boolean> {
  const { confirm } = await import("@inquirer/prompts");
  return confirm({ message, default: false });
}
