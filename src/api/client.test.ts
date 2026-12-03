import { afterEach, describe, expect, it, vi } from "vitest";
import { DoorayApiClient } from "./client.js";

// ky.create 에 준 parseJson (ADR-051) 이 실제로 연결됐는지 확인한다.
// grep 은 문자열이 있는지만 보고, 기존 테스트는 큰 정수를 다루지 않아 연결 자체를 검증하지 못한다.
describe("DoorayApiClient — 응답 JSON 파싱", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("19자리 식별자는 문자열로, 안전 범위 값은 숫자로 온다", async () => {
    const body =
      '{"header":{"resultCode":0,"resultMessage":"","isSuccessful":true},' +
      '"result":{"id":1234567890123456789,"channelId":2222333344445555666,"sentAt":1788834599820,"seq":259}}';

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const client = new DoorayApiClient("api-key", "https://api.dooray.com");
    const response = await client.sendDirectMessage("<memberId>", "메시지");

    expect(response.result.id).toBe("1234567890123456789");
    expect(response.result.channelId).toBe("2222333344445555666");
    expect((response.result as unknown as { sentAt: unknown }).sentAt).toBe(1788834599820);
    expect((response.result as unknown as { seq: unknown }).seq).toBe(259);
  });
});

describe("DoorayApiClient — 429", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("재시도를 다 써도 429 면 다른 API 오류와 다른 종료 코드로 끝난다", async () => {
    const { EXIT_RATE_LIMITED } = await import("../utils/exit-codes.js");
    // Retry-After 0 으로 재시도 대기를 없앤다.
    const fetchMock = vi.fn(
      async () => new Response("{}", { status: 429, headers: { "Retry-After": "0" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = new DoorayApiClient("api-key", "https://api.dooray.com");
    await expect(client.getMe()).rejects.toMatchObject({
      exitCode: EXIT_RATE_LIMITED,
      message: expect.stringContaining("429"),
      retryAfterMs: 0,
    });
    // ky 의 재시도 3회를 거친 뒤다.
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("Retry-After 초를 그대로 기다린 뒤 성공한다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            header: { isSuccessful: true, resultCode: 0, resultMessage: "" },
            result: { id: "1111222233334444555", name: "홍길동", defaultOrganization: { id: "org-1" } },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    const client = new DoorayApiClient("api-key", "https://api.dooray.com");
    await expect(client.getMe()).resolves.toMatchObject({ result: { id: "1111222233334444555" } });
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("DoorayApiClient — streams", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("size·before·read 를 쿼리로 보낸다", async () => {
    const fetchMock = vi.fn(
      async (_req: Request) =>
        new Response('{"header":{"isSuccessful":true,"resultCode":0,"resultMessage":""},"result":[]}', {
          status: 200,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const client = new DoorayApiClient("api-key", "https://api.dooray.com");
    await client.getStreams({ size: 50, before: "1793581200000000000", read: false });
    const url = new URL((fetchMock.mock.calls[0][0] as Request).url);
    expect(url.pathname).toBe("/common/v1/streams");
    expect(url.searchParams.get("size")).toBe("50");
    expect(url.searchParams.get("before")).toBe("1793581200000000000");
    expect(url.searchParams.get("read")).toBe("false");
  });
});
