/**
 * 첨부 파일 API 의 307 을 따라갈 때 쓰는 판정과 요청 helper 다. 인증 헤더를 다시 싣는 규칙의 원본은 이 주석이다.
 * 공개 API 의 파일 서버 요청은 `api/public/http.ts` 의 `requestFileServer` 가 보낸다.
 *
 * ## 307 을 직접 따라가는 이유
 *
 * - Dooray 파일 API 는 307 Temporary Redirect 로 실제 파일 서버(`file-api.<도메인>`) 주소를 준다.
 *   업무·드라이브 다운로드는 `?media=raw` 를 붙여 307 을 받는다.
 * - HTTP 클라이언트의 자동 redirect 는 Authorization 헤더와 요청 body 를 떼어 인증에 실패한다.
 *   그래서 첫 요청을 `redirect: "manual"` 로 보내고, `location` 에 인증 헤더를 다시 실어 두 번째 요청을 보낸다.
 * - 업로드의 첫 요청은 `ky` 가 아니라 `fetch` 를 직접 쓴다. ky 는 307 과 `redirect: "manual"` 조합에서 정상 동작하지 않는다.
 * - 파일 서버 요청도 ky 인스턴스로 보내지 않는다. 그 `prefix`, 재시도, 토큰 버킷은 api 서버용이다.
 *
 * ## 인증 헤더를 다시 싣는 조건
 *
 * `location` 은 응답이 정하는 값이다. 확인 없이 따라가면 서버 응답 하나로 토큰이 다른 호스트로 나간다. 조건을 하나도 빼지 않는다.
 *
 * 1. api 서버의 status 가 307 일 때만 따라간다. 다운로드는 307 이 아니면 파일 서버를 부르지 않고 실패한다.
 * 2. `location` 이 `https` 다.
 * 3. 호스트는 API 주소에서 끌어낸다. API 호스트가 `api.` 로 시작하면 그 `api` 를 뺀 도메인과 하위 도메인을 허용한다.
 *    `api.` 로 시작하지 않거나 IP 주소면 API 호스트 자신만 허용한다.
 *    `https://api.dooray.com` 이면 `file-api.dooray.com` 은 되고 `dooray.com.example.net` 이나 `http://` 주소는 안 된다.
 * 4. 어긋나면 인증 헤더를 보내지 않고 `EXIT_API_ERROR` 로 멈춘다. 오류에는 그 주소의 origin 만 싣는다. 경로와 쿼리에 서명 같은 값이 있을 수 있다.
 * 5. 한 번만 따라간다. 파일 서버 요청도 `redirect: "manual"` 로 보내고, 파일 서버가 다시 redirect 하면 멈춘다.
 * 6. 첫 요청 경로의 id 는 `apiPath` 로 만든다(`encodeURIComponent`, 빈 값·`.`·`..` 거부). 인증 헤더가 다른 경로로 가지 않게 한다.
 *
 * ## 조건 3 을 이렇게 정한 이유
 *
 * - 호스트 목록을 고정하면 클라우드가 늘 때마다 고쳐야 하고, 설정의 API 주소와 어긋날 수 있다.
 * - `api` 하나만 빼므로 `api.dooray.com` 설정이 `gov-dooray.com` 을 믿는 일은 없다.
 * - `api.` 로 시작하지 않는 주소에서 앞 이름을 무조건 떼면 `example.co.kr` 설정이 `co.kr` 전체를 믿게 된다.
 *   IP 주소에서 떼면 `10.168.0.5` 설정이 `99.168.0.5` 를 믿게 된다.
 * - `file-api.` 로 좁히지 않는다. 실측한 것은 `file-api.dooray.com` 하나뿐이라, 좁히면 다른 클라우드에서 첨부가 모두 막힐 수 있다.
 *   같은 회사가 운영하는 도메인 안이라 위험이 작다고 판단했다.
 *
 * ## 응답 시간 제한
 *
 * 다운로드의 파일 서버 요청은 응답 헤더가 30초 안에 오지 않으면 끊는다. 헤더를 받은 뒤에는 시간을 재지 않는다.
 * 전체 시간을 끊으면 큰 파일이 중간에 잘린다. 막으려는 것은 서버가 답하지 않아 명령이 끝나지 않는 경우다.
 * 업로드에는 걸지 않는다. 본문을 다 보낸 뒤에야 헤더가 와서 이 제한이 곧 전송 시간 제한이 된다.
 *
 * ## 실측 (2026-10-23)
 *
 * API 주소가 `https://api.dooray.com` 인 테넌트에서 업무 첨부 다운로드 경로가 `307` 과
 * `location: https://file-api.dooray.com/...` 를 줬다. status 와 `location` 의 scheme·host 만 확인했다.
 *
 * 확인하지 못한 것:
 * - 공공·공공 업무망·금융 클라우드(`api.gov-dooray.com`, `api.gov-dooray.co.kr`, `api.dooray.co.kr`)의 `location` 이
 *   같은 모양(`file-api.<도메인>`)인지. 다르면 인증 헤더를 보내지 않고 멈추는 쪽으로 틀린다.
 * - 위키 첨부와 업로드의 `location` 호스트. 업무 다운로드와 같은 파일 서버라고 가정한다.
 *
 * 웹 세션 방식은 `isTrustedFileHost` 를 쓰지 않고 `api/web/http.ts` 의 더 좁은 규칙으로 판정한다. 둘을 합치지 않는다.
 */
import { isIP } from "node:net";
import { DoorayCliError } from "../utils/errors.js";
import { EXIT_API_ERROR } from "../utils/exit-codes.js";
import { sanitizeForTerminal } from "../utils/sanitize.js";

/** 파일 서버의 응답 헤더를 기다리는 시간. 다운로드에만 쓴다. 업로드는 본문 전송이 끝나야 헤더가 와서 이 값이 전송 시간 제한이 된다. */
export const FILE_RESPONSE_TIMEOUT_MS = 30_000;

/** 인증 헤더를 실어 보내도 되는 파일 서버 주소인지 본다. 파일 머리 주석의 조건 2·3 이다. */
export function isTrustedFileHost(location: string, baseUrl: string): boolean {
  let target: URL;
  let base: URL;
  try {
    target = new URL(location);
    base = new URL(baseUrl);
  } catch {
    return false;
  }
  if (target.protocol !== "https:") return false;
  const host = base.hostname;
  const labels = host.split(".");
  if (isIP(host) !== 0 || labels[0] !== "api" || labels.length < 3) return target.hostname === host;
  const domain = labels.slice(1).join(".");
  return target.hostname === domain || target.hostname.endsWith(`.${domain}`);
}

/** 판정에 걸린 주소를 오류에 실을 때 쓴다. 경로와 쿼리에는 서명 같은 값이 있을 수 있어 origin 만 낸다. */
export function describeOrigin(location: string): string {
  try {
    return sanitizeForTerminal(new URL(location).origin);
  } catch {
    return "(읽을 수 없는 주소)";
  }
}

/** 응답 헤더가 올 때까지만 시간을 재는 `fetch`. 헤더를 받은 뒤에는 타이머를 지운다(이유는 파일 머리 주석). */
export async function fetchWithResponseTimeout(
  url: string,
  init: RequestInit,
  label: string,
  timeoutMs: number = FILE_RESPONSE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new DoorayCliError(
        `${label} 실패: 서버가 ${Math.round(timeoutMs / 1000)}초 안에 응답하지 않았습니다.`,
        EXIT_API_ERROR,
      );
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
