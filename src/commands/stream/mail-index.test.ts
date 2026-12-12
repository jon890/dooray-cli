import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import type { MailIndexEntry, MailIndexPage } from "@/api/stream/types.js";
import { WebSessionExpiredError } from "@/api/web/http.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_AUTH_ERROR, EXIT_PARAM_ERROR, EXIT_RATE_LIMITED } from "@/utils/exit-codes.js";
import { MAX_PAGES } from "./feed.js";
import { normalizeArrivalTime } from "./mail-feed.js";

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  createClient: vi.fn(),
  getMailIndexPage: vi.fn(),
}));

vi.mock("@/config/store.js", () => ({
  getConfig: mocks.getConfig,
  configReadErrorMessage: () => "설정 파일을 읽을 수 없습니다.",
  warnConfigFileSecurity: vi.fn(),
}));
vi.mock("@/api/dooray-client.js", () => ({ createClient: mocks.createClient }));
vi.mock("@/utils/spinner.js", () => ({ startSpinner: vi.fn(), stopSpinner: vi.fn() }));

const NOW = Date.parse("2026-12-10T12:00:00+09:00");
const MIN = 60_000;

/** 그 시각의 나노초 커서. 실제 서버 커서와 같은 자릿수다. */
function ns(iso: string): string {
  return `${Date.parse(iso)}000000`;
}

function mail(id: string, createdAt: string | undefined, subject = `제목 ${id}`): MailIndexEntry {
  return { id, ...(createdAt !== undefined && { createdAt }), subject, folder: { id: "100", name: "받은 편지함" } };
}

function page(mails: MailIndexEntry[], cursor?: string, cards = mails.length): MailIndexPage {
  return { cards, mails, ...(cursor !== undefined && { cursor }) };
}

/** 받은 순서대로 페이지를 돌려주는 가짜 웹 클라이언트. 다 쓰면 빈 페이지다. */
function servePages(...pages: (MailIndexPage | Error)[]): void {
  let i = 0;
  mocks.getMailIndexPage.mockImplementation(async () => {
    const next = pages[i++] ?? page([]);
    if (next instanceof Error) throw next;
    return next;
  });
}

let stdout: string;
let stderr: string;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.getConfig.mockReset().mockResolvedValue({ state: "ok", config: { authMode: "web", sessionCookie: "SESSION=s" } });
  mocks.getMailIndexPage.mockReset();
  mocks.createClient.mockReset().mockReturnValue({ getMailIndexPage: mocks.getMailIndexPage });
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function run(args: string[]): Promise<void> {
  const { streamMailIndexCommand } = await import("./mail-index.js");
  const program = new Command().option("--json").option("--quiet").exitOverride();
  const stream = new Command("stream").exitOverride();
  stream.addCommand(streamMailIndexCommand.exitOverride());
  program.addCommand(stream);
  await program.parseAsync(["node", "dooray", ...args]);
}

describe("도착 시각 모양 맞추기", () => {
  it("콜론 있는 오프셋과 초 단위 시각은 그대로 둔다", () => {
    expect(normalizeArrivalTime("2026-12-10T09:00:01+09:00")?.text).toBe("2026-12-10T09:00:01+09:00");
  });

  it("콜론 없는 오프셋은 콜론을 넣고, 소수 초는 떼어 초 단위로 낸다", () => {
    expect(normalizeArrivalTime("2026-12-10T09:00:01.789+0900")?.text).toBe("2026-12-10T09:00:01+09:00");
  });

  it("Z 는 +00:00 으로 낸다", () => {
    expect(normalizeArrivalTime("2026-12-10T00:00:01Z")?.text).toBe("2026-12-10T00:00:01+00:00");
  });

  it("비교용 밀리초는 떼기 전 소수 초까지 살린다", () => {
    expect(normalizeArrivalTime("2026-12-10T09:00:01.789+09:00")?.ms).toBe(Date.parse("2026-12-10T09:00:01.789+09:00"));
  });

  it("오프셋이 없거나 시각이 아니거나 값이 없으면 읽을 수 없는 시각이다", () => {
    expect(normalizeArrivalTime("2026-12-10T09:00:01")).toBeUndefined();
    expect(normalizeArrivalTime("어제")).toBeUndefined();
    expect(normalizeArrivalTime("2026-13-45T09:00:01+09:00")).toBeUndefined();
    expect(normalizeArrivalTime(undefined)).toBeUndefined();
  });
});

describe("stream mail-index 명령 — 성공", () => {
  it("시작 시각 이후 도착한 메일을 모든 페이지에서 모으고 앞선 메일은 빼며, 커서가 시작 시각보다 여유 이상 앞서면 멈춘다", async () => {
    servePages(
      page([mail("m-3", "2026-12-10T11:00:00+09:00"), mail("m-2", "2026-12-10T10:30:00+09:00")], ns("2026-12-10T10:20:00+09:00")),
      // 커서는 since 를 막 지났지만 여유(1분) 안이라 한 페이지 더 받는다.
      page([mail("m-1", "2026-12-10T10:00:30+09:00"), mail("m-0", "2026-12-10T09:59:00+09:00")], ns("2026-12-10T09:59:30+09:00")),
      page([mail("m-old", "2026-12-10T09:30:00+09:00")], ns("2026-12-10T09:00:00+09:00")),
    );
    await run(["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(JSON.parse(stdout).map((m: { id: string }) => m.id)).toEqual(["m-3", "m-2", "m-1"]);
    expect(mocks.getMailIndexPage).toHaveBeenCalledTimes(3);
    expect(mocks.getMailIndexPage.mock.calls[1][0]).toEqual({ size: 200, before: ns("2026-12-10T10:20:00+09:00") });
  });

  it("JSON 원소는 id, createdAt, subject, folder 만 가지고 ID 는 19자리 문자열 그대로다", async () => {
    servePages(page([{ id: "1234567890123456789", createdAt: "2026-12-10T11:00:00.5+0900", subject: "안내", folder: { id: "9876543210987654321", name: "받은 편지함" } }], ns("2026-12-10T08:00:00+09:00")));
    await run(["--json", "stream", "mail-index", "--since", "prev-1d"]);
    expect(stdout).toContain('"id": "1234567890123456789"');
    expect(JSON.parse(stdout)).toEqual([
      { id: "1234567890123456789", createdAt: "2026-12-10T11:00:00+09:00", subject: "안내", folder: { id: "9876543210987654321", name: "받은 편지함" } },
    ]);
  });

  it("시작 시각과 같은 밀리초에 도착한 메일은 포함하고 1ms 앞선 메일은 뺀다", async () => {
    servePages(page([mail("same", "2026-12-10T10:00:00+09:00"), mail("before", "2026-12-10T09:59:59.999+09:00")], ns("2026-12-10T09:00:00+09:00")));
    await run(["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(JSON.parse(stdout).map((m: { id: string }) => m.id)).toEqual(["same"]);
  });

  it("페이지를 넘기는 사이 같은 메일 ID 가 다시 오면 처음 것만 남긴다", async () => {
    servePages(
      page([mail("m-1", "2026-12-10T11:00:00+09:00", "처음")], ns("2026-12-10T10:50:00+09:00")),
      page([mail("m-1", "2026-12-10T11:00:00+09:00", "다시")], ns("2026-12-10T09:00:00+09:00")),
    );
    await run(["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(JSON.parse(stdout)).toMatchObject([{ id: "m-1", subject: "처음" }]);
  });

  it("카드가 없는 페이지가 오면 끝까지 읽은 것으로 보고 성공한다", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00")], ns("2026-12-10T10:50:00+09:00")), page([]));
    await run(["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(JSON.parse(stdout)).toHaveLength(1);
  });

  it("메일이 아닌 카드만 있는 페이지는 결과에 넣지 않고 성공에 영향을 주지 않는다", async () => {
    servePages(page([], ns("2026-12-10T10:50:00+09:00"), 3), page([mail("m-1", "2026-12-10T10:40:00+09:00")], ns("2026-12-10T09:00:00+09:00")));
    await run(["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(JSON.parse(stdout).map((m: { id: string }) => m.id)).toEqual(["m-1"]);
  });

  it("미래 시작 시각은 거절하지 않고 빈 배열로 성공한다", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00")], ns("2026-12-10T10:50:00+09:00")));
    await run(["--json", "stream", "mail-index", "--since", "2026-12-11T00:00:00+09:00"]);
    expect(JSON.parse(stdout)).toEqual([]);
  });

  it("표는 시각, 메일 ID, 제목 열을 낸다", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00", "주간 안내")], ns("2026-12-10T09:00:00+09:00")));
    await run(["stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(stdout).toContain("메일 ID");
    expect(stdout).toContain("2026-12-10 11:00");
    expect(stdout).toContain("m-1");
    expect(stdout).toContain("주간 안내");
  });

  it("--quiet 은 메일 ID 만 한 줄씩 낸다", async () => {
    servePages(page([mail("m-2", "2026-12-10T11:00:00+09:00"), mail("m-1", "2026-12-10T10:30:00+09:00")], ns("2026-12-10T09:00:00+09:00")));
    await run(["--quiet", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"]);
    expect(stdout).toBe("m-2\nm-1\n");
  });
});

describe("stream mail-index 명령 — 끝까지 읽지 못하면 실패하고 stdout 을 비운다", () => {
  const SINCE = ["--json", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"];
  const first = () => page([mail("m-1", "2026-12-10T11:00:00+09:00")], ns("2026-12-10T10:50:00+09:00"));

  async function expectFail(exitCode: number): Promise<void> {
    await expect(run(SINCE)).rejects.toMatchObject({ exitCode });
    expect(stdout).toBe("");
  }

  it("페이지 상한에 닿으면 종료 코드 1", async () => {
    let n = 0;
    mocks.getMailIndexPage.mockImplementation(async () => {
      n += 1;
      // 커서가 매번 달라지고 since 를 넘지 않는다.
      return page([mail(`m-${n}`, "2026-12-10T11:00:00+09:00")], `${Date.parse("2026-12-10T11:00:00+09:00") - n}000000`);
    });
    await expectFail(EXIT_API_ERROR);
    expect(n).toBe(MAX_PAGES);
    expect(stderr).toBe("");
  });

  it("같은 커서가 되풀이되면 종료 코드 1", async () => {
    servePages(first(), first());
    await expectFail(EXIT_API_ERROR);
  });

  it("카드가 있는데 다음 커서가 없으면 종료 코드 1", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00")]));
    await expectFail(EXIT_API_ERROR);
  });

  it("다음 커서를 시각으로 읽을 수 없으면 종료 코드 1", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00")], "abc"));
    await expectFail(EXIT_API_ERROR);
  });

  it("메일 하나에 도착 시각이 없으면 종료 코드 1", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00"), mail("m-2", undefined)], ns("2026-12-10T09:00:00+09:00")));
    await expectFail(EXIT_API_ERROR);
  });

  it("메일 하나의 도착 시각에 오프셋이 없으면 종료 코드 1", async () => {
    servePages(page([mail("m-1", "2026-12-10T11:00:00")], ns("2026-12-10T09:00:00+09:00")));
    await expectFail(EXIT_API_ERROR);
  });

  it("둘째 페이지에서 세션이 끊기면(인증 실패) 종료 코드 2", async () => {
    servePages(first(), new WebSessionExpiredError());
    await expectFail(EXIT_AUTH_ERROR);
  });

  it("둘째 페이지에서 통신 오류가 나면 종료 코드 1", async () => {
    servePages(first(), new DoorayCliError("웹 요청 중 네트워크 오류가 발생했습니다.", EXIT_API_ERROR));
    await expectFail(EXIT_API_ERROR);
  });

  it("둘째 페이지에서 호출 한도를 넘으면 종료 코드 6", async () => {
    servePages(first(), new DoorayCliError("API 호출 한도를 넘었습니다 (429).", EXIT_RATE_LIMITED));
    await expectFail(EXIT_RATE_LIMITED);
  });
});

describe("stream mail-index 명령 — 호출 전 거절", () => {
  it("지금에서 15일 전 시작 시각은 설정을 읽거나 API 를 부르지 않고 종료 코드 3", async () => {
    await expect(run(["stream", "mail-index", "--since", "prev-15d"])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect(mocks.getConfig).not.toHaveBeenCalled();
    expect(mocks.getMailIndexPage).not.toHaveBeenCalled();
    expect(stdout).toBe("");
  });

  it("14×24시간보다 1분 앞선 시각은 거절하고, 정확히 14×24시간 전은 받는다", async () => {
    const iso = (ms: number) => new Date(ms).toISOString().replace("Z", "+00:00");
    await expect(run(["stream", "mail-index", "--since", iso(NOW - 14 * 24 * 60 * MIN - MIN)])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    servePages(page([]));
    await run(["--json", "stream", "mail-index", "--since", iso(NOW - 14 * 24 * 60 * MIN)]);
    expect(JSON.parse(stdout)).toEqual([]);
  });

  it("prev-14d 는 정확히 14×24시간 전이라 거절하지 않는다", async () => {
    servePages(page([]));
    await run(["--json", "stream", "mail-index", "--since", "prev-14d"]);
    expect(JSON.parse(stdout)).toEqual([]);
  });

  it("읽을 수 없는 --since 는 종료 코드 3", async () => {
    await expect(run(["stream", "mail-index", "--since", "어제"])).rejects.toMatchObject({ exitCode: EXIT_PARAM_ERROR });
  });

  it("--since 가 없으면 명령이 실행되지 않는다", async () => {
    await expect(run(["stream", "mail-index"])).rejects.toMatchObject({ code: "commander.missingMandatoryOptionValue" });
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
});

describe("stream mail-index 명령 — 인증 방식", () => {
  const SINCE = ["--quiet", "stream", "mail-index", "--since", "2026-12-10T10:00:00+09:00"];
  const SETUP_HINT = "dooray config set session-cookie -";

  function useConfig(config: Record<string, unknown>): void {
    mocks.getConfig.mockResolvedValue({ state: "ok", config });
  }

  it("API 키 방식이어도 저장된 SESSION 쿠키가 있으면 웹 클라이언트로 메일을 읽는다", async () => {
    useConfig({ authMode: "api-key", apiKey: "k", sessionCookie: "SESSION=s" });
    servePages(page([mail("m-1", "2026-12-10T11:00:00+09:00")], ns("2026-12-10T09:00:00+09:00")));
    await run(SINCE);
    expect(mocks.createClient).toHaveBeenCalledWith(expect.objectContaining({ authMode: "web", sessionCookie: "SESSION=s" }));
    expect(stdout).toBe("m-1\n");
  });

  it("API 키 방식에 SESSION 쿠키가 없으면 API 를 부르지 않고 쿠키 저장 안내와 함께 종료 코드 3", async () => {
    useConfig({ authMode: "api-key", apiKey: "k" });
    const err = await run(SINCE).catch((e: unknown) => e);
    expect(err).toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect((err as Error).message).toContain(SETUP_HINT);
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(stdout).toBe("");
  });

  it("API 키 방식에서 SESSION 쿠키가 만료됐으면 쿠키 저장 안내와 함께 종료 코드 3", async () => {
    useConfig({ authMode: "api-key", apiKey: "k", sessionCookie: "SESSION=old" });
    servePages(new WebSessionExpiredError());
    const err = await run(SINCE).catch((e: unknown) => e);
    expect(err).toMatchObject({ exitCode: EXIT_PARAM_ERROR });
    expect((err as Error).message).toContain(SETUP_HINT);
    expect(stdout).toBe("");
  });

  it("웹 방식에서 SESSION 쿠키가 만료되면 지금처럼 인증 실패 종료 코드 2", async () => {
    servePages(new WebSessionExpiredError());
    await expect(run(SINCE)).rejects.toMatchObject({ exitCode: EXIT_AUTH_ERROR });
    expect(stdout).toBe("");
  });
});
