import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPublicClient } from "@/api/public/index.js";
import { PublicHttp } from "@/api/public/http.js";
import { createWebClient } from "@/api/web/index.js";
import { DriveDuplicateError } from "./shared.js";

const api = "https://api.dooray.com";
const web = "https://example.dooray.com";
const files = "https://file-api.dooray.com";
const header = { isSuccessful: true, resultCode: 0, resultMessage: "" };
const sample = { id: "12", name: "example.txt", driveId: "20", type: "file", size: 3 };
const fetchMock = vi.fn<typeof fetch>();
const request = (index: number) => new Request(...fetchMock.mock.calls[index]!);
const publicClient = () => createPublicClient(new PublicHttp("fixture-key", api));
const webClient = () => createWebClient("fixture-session", web, api);
const ok = (result: unknown, extra = {}) => Response.json({ header, result, ...extra });
const fail = (resultCode: number, resultMessage: string) =>
  Response.json({ header: { isSuccessful: false, resultCode, resultMessage }, result: null });
const redirect = () => new Response(null, { status: 307, headers: { location: `${files}/file` } });
let fixtureDir: string;
let filePath: string;

beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  fixtureDir = await mkdtemp(join(tmpdir(), "drive-api-"));
  filePath = join(fixtureDir, "example.txt");
  await writeFile(filePath, "abc");
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(fixtureDir, { recursive: true, force: true });
});

describe.each([
  { mode: "공개", client: publicClient, base: `${api}/drive/v1`, webMode: false },
  { mode: "웹", client: webClient, base: `${web}/v2/wapi`, webMode: true },
])("$mode 드라이브 쓰기", ({ client, base, webMode }) => {
  it("폴더 생성, 이동, 휴지통 이동, 영구 삭제 요청과 항목 수 조회", async () => {
    const requests: Request[] = [];
    const responses = [
      ok(webMode ? { contents: [sample], totalCount: 9 } : [sample], { totalCount: 9 }),
      ok(webMode ? { content: { id: 14 } } : { id: "14" }),
    ];
    fetchMock.mockImplementation(async (input, init) => {
      requests.push(input instanceof Request ? input.clone() : new Request(input, init));
      return responses.shift() ?? ok(null);
    });
    const drive = client();
    expect(await drive.countDriveChildren("20", "22")).toBe(9);
    expect(await drive.createDriveFolder("20", "22", "새 폴더")).toEqual({ id: "14" });
    await drive.moveDriveFile("20", "12", "14");
    await drive.moveDriveFile("20", "12", "trash");
    await drive.deleteDriveFile("20", "12");

    const filesPath = `${base}/drives/20/files`;
    expect(requests).toHaveLength(5);
    const [list, mkdir, move, trash, remove] = requests as [Request, Request, Request, Request, Request];
    expect(list.url).toBe(`${filesPath}?parentId=22&page=0&size=1`);
    expect([mkdir.method, mkdir.url, await mkdir.json()])
      .toEqual(["POST", `${filesPath}/22/create-folder`, { name: "새 폴더" }]);
    expect([move.method, move.url, await move.json()])
      .toEqual(["POST", `${filesPath}/12/move`, { destinationFileId: "14" }]);
    expect(await trash.json()).toEqual({ destinationFileId: "trash" });
    expect([remove.method, remove.url]).toEqual(["DELETE", `${filesPath}/12`]);
  });

  it("쓰기 실패를 성공으로 처리하지 않고 충돌, 권한, 누락을 구분한다", async () => {
    fetchMock.mockResolvedValueOnce(webMode ? fail(-100202, "Duplicate request.") : new Response(null, { status: 409 }))
      .mockResolvedValueOnce(fail(-15900700, "MOVE_POLICY_ERROR_MOVE_TARGET_ERROR"))
      .mockResolvedValueOnce(fail(webMode ? -700100 : -15700100, "No access authority."))
      .mockResolvedValueOnce(webMode ? fail(-100201, "요청한 내용을 찾을 수 없습니다.") : new Response(null, { status: 404 }));
    const drive = client();
    await expect(drive.createDriveFolder("20", "22", "새 폴더")).rejects.toBeInstanceOf(DriveDuplicateError);
    await expect(drive.moveDriveFile("20", "12", "14")).rejects.toMatchObject({
      exitCode: 1, message: expect.stringContaining("MOVE_POLICY_ERROR_MOVE_TARGET_ERROR"),
    });
    await expect(drive.deleteDriveFile("20", "12")).rejects.toMatchObject({
      exitCode: 2, message: expect.stringContaining("No access authority."),
    });
    await expect(drive.createDriveFolder("20", "99", "새 폴더")).rejects.toMatchObject({
      exitCode: 1, message: expect.stringContaining("찾을 수 없습니다"),
    });
  });
});

describe.each([
  { mode: "공개", client: publicClient },
  { mode: "웹", client: webClient },
])("$mode 드라이브 권한 거절 안내", ({ client }) => {
  it("공유받은 폴더 업로드의 결과 코드 -15400204 를 권한 오류로 보고 원인을 알린다", async () => {
    fetchMock.mockResolvedValueOnce(fail(-15400204, "No access authority"));
    await expect(client().listDriveFiles("20", "22")).rejects.toMatchObject({
      exitCode: 2, message: expect.stringMatching(/No access authority[\s\S]*공유받은 권한에 이 작업/),
    });
  });

  it("HTTP 403 을 권한 오류로 보고 원인을 알린다", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ header: { isSuccessful: false, resultCode: -1, resultMessage: "Forbidden" } }, { status: 403 }));
    await expect(client().listDriveFiles("20", "22")).rejects.toMatchObject({
      exitCode: 2, message: expect.stringContaining("프로젝트 멤버가 아닐 수 있습니다"),
    });
  });
});

describe("웹 드라이브 세션 만료", () => {
  it("세션 만료는 드라이브 권한 안내로 바꾸지 않는다", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const error = await webClient().listDriveFiles("20", "22").catch((caught: unknown) => caught);
    expect(error).toMatchObject({ exitCode: 2 });
    expect((error as Error).message).not.toContain("공유받은 권한");
  });
});

describe("공개 드라이브 API", () => {
  it("프로젝트와 개인 드라이브, root 하위 유형, 모든 페이지를 읽는다", async () => {
    fetchMock.mockResolvedValueOnce(ok({ drive: { id: "20" } }))
      .mockResolvedValueOnce(ok([{ id: "21", type: "private" }]))
      .mockResolvedValueOnce(ok([{ id: "99", subType: "trash" }, { id: "22", subType: "root" }]))
      .mockResolvedValueOnce(ok([sample], { totalCount: 2 }))
      .mockResolvedValueOnce(ok([{ ...sample, id: "13", type: "folder" }], { totalCount: 2 }));
    const client = publicClient();
    expect(await client.getDriveByProject("30")).toBe("20");
    expect(await client.getPrivateDrive()).toBe("21");
    expect(await client.getRootFolder("20")).toBe("22");
    expect(await client.listDriveFiles("20", "22")).toEqual([sample, { ...sample, id: "13", type: "folder" }]);
    expect(request(0).url).toBe(`${api}/project/v1/projects/30`);
    expect(new URL(request(1).url).searchParams.get("type")).toBe("private");
    expect(new URL(request(2).url).searchParams.get("subTypes")).toBe("root,trash");
    expect(new URL(request(4).url).searchParams).toEqual(new URLSearchParams({ parentId: "22", page: "1", size: "100" }));
  });

  it("파일 ID로 먼저 메타를 읽고 드라이브가 있는 raw 경로의 307을 따른다", async () => {
    fetchMock.mockResolvedValueOnce(ok(sample)).mockResolvedValueOnce(redirect())
      .mockResolvedValueOnce(new Response("abc"));
    const client = publicClient();
    expect(await client.getDriveFileMeta("12")).toEqual(sample);
    expect(await (await client.downloadDriveFile("20", "12")).text()).toBe("abc");
    expect(request(0).url).toBe(`${api}/drive/v1/files/12?media=meta`);
    expect(request(1).url).toBe(`${api}/drive/v1/drives/20/files/12?media=raw`);
    expect(request(2).url).toBe(`${files}/file`);
    expect(request(2).headers.get("authorization")).toBe("dooray-api fixture-key");
  });

  it("POST와 PUT의 307을 같은 메서드와 multipart 파일로 따른다", async () => {
    fetchMock.mockResolvedValueOnce(redirect()).mockResolvedValueOnce(ok(sample))
      .mockResolvedValueOnce(redirect()).mockResolvedValueOnce(ok({ id: "12", version: 1 }));
    const client = publicClient();
    expect(await client.uploadDriveFile("20", "22", filePath)).toEqual(sample);
    expect(await client.uploadDriveFileVersion("20", "12", filePath)).toEqual({ id: "12", version: 1 });
    expect(request(0).url).toBe(`${api}/drive/v1/drives/20/files?parentId=22`);
    expect(request(2).url).toBe(`${api}/drive/v1/drives/20/files/12?media=raw`);
    for (const [index, method] of [[1, "POST"], [3, "PUT"]] as const) {
      const sent = request(index);
      const part = (await sent.formData()).get("file") as File;
      expect(sent.method).toBe(method);
      expect([part.name, part.type, await part.text()]).toEqual(["example.txt", "text/plain", "abc"]);
    }
  });

  it("파일 서버의 409, HTTP 200 권한 오류, 메타 500을 구분한다", async () => {
    fetchMock.mockResolvedValueOnce(redirect()).mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(fail(-15700100, "No access authority."))
      .mockResolvedValueOnce(fail(-15700100, "No access authority."))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    const client = publicClient();
    await expect(client.uploadDriveFile("20", "22", filePath)).rejects.toBeInstanceOf(DriveDuplicateError);
    await expect(client.uploadDriveFile("20", "22", filePath)).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("No access authority.") });
    await expect(client.downloadDriveFile("20", "12")).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("No access authority.") });
    await expect(client.getDriveFileMeta("12")).rejects.toMatchObject({ exitCode: 1, message: expect.stringContaining("찾을 수 없") });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});

describe("웹 드라이브 API", () => {
  it("SESSION으로 조회하고 웹 전용 필드를 빼며 식별자와 날짜를 공개 형식으로 바꾼다", async () => {
    fetchMock.mockResolvedValueOnce(ok({ content: { id: 20 } }))
      .mockResolvedValueOnce(ok({ contents: [{ id: 21, type: "private" }] }))
      .mockResolvedValueOnce(ok({ contents: [{ id: 22, subType: "root" }] }))
      .mockResolvedValueOnce(ok({ contents: [{
        ...sample, id: 12, driveId: 20, projectId: 30, tenantId: 1, createdAt: "2026-12-01T18:00:00+09:00",
        createOrganizationMemberId: 101, lastUpdateOrganizationMemberId: "102", parentFile: { id: 22 }, webOfficeUrl: "/internal",
      }], totalCount: 2 }))
      .mockResolvedValueOnce(ok({ contents: [sample], totalCount: 2 }))
      .mockResolvedValueOnce(ok({ content: sample }));
    const client = webClient();
    expect(await client.getDriveByProject("30")).toBe("20");
    expect(await client.getPrivateDrive()).toBe("21");
    expect(await client.getRootFolder("20")).toBe("22");
    expect(await client.listDriveFiles("20", "22")).toEqual([{
      ...sample, createdAt: "2026-12-01T09:00:00.000Z",
      creator: { organizationMemberId: "101" }, lastUpdater: { organizationMemberId: "102" }, parentFile: { id: "22" },
    }, sample]);
    expect(await client.getDriveFileMeta("12", "20")).toEqual(sample);
    expect(request(0).url).toBe(`${web}/v2/wapi/drives/30`);
    expect(request(0).headers.get("cookie")).toBe("SESSION=fixture-session");
    expect(new URL(request(4).url).searchParams.get("page")).toBe("1");
    expect(request(5).url).toBe(`${web}/v2/wapi/drives/20/files/12`);
  });

  it("업로드 응답과 큰 숫자로 온 새 버전 ID를 보존하고 다운로드 바이트를 받는다", async () => {
    fetchMock.mockResolvedValueOnce(ok({ content: sample }))
      .mockResolvedValueOnce(new Response('{"header":{"isSuccessful":true},"result":{"content":{"id":9007199254740993,"version":1}}}', {
        headers: { "content-type": "application/json" },
      }))
      .mockResolvedValueOnce(new Response("abc", { headers: { "content-disposition": 'attachment; filename="example.txt"' } }));
    const client = webClient();
    expect(await client.uploadDriveFile("20", "22", filePath)).toEqual(sample);
    expect(await client.uploadDriveFileVersion("20", "12", filePath)).toEqual({ id: "9007199254740993", version: 1 });
    expect(await (await client.downloadDriveFile("20", "12")).text()).toBe("abc");
    expect(request(0).url).toBe(`${web}/drive/v1/uploads/20?parentId=22`);
    expect(request(1).url).toBe(`${web}/drive/v1/uploads/20/12/update`);
    expect(request(1).method).toBe("POST");
    expect(request(2).url).toBe(`${web}/drive/v1/downloads/20/12`);
  });

  it("드라이브 미지정은 요청 전에 거부하고 웹 결과 코드를 번역한다", async () => {
    fetchMock.mockResolvedValueOnce(fail(-700100, "접근 권한이 없습니다."))
      .mockResolvedValueOnce(fail(-100201, "요청한 내용을 찾을 수 없습니다."))
      .mockResolvedValueOnce(fail(-15100202, "같은 이름"));
    const client = webClient();
    await expect(client.getDriveFileMeta("12")).rejects.toMatchObject({ exitCode: 3 });
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(client.listDriveFiles("20", "22")).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining("접근 권한") });
    await expect(client.getDriveFileMeta("12", "20")).rejects.toMatchObject({ exitCode: 1, message: expect.stringContaining("찾을 수 없") });
    await expect(client.uploadDriveFile("20", "22", filePath)).rejects.toBeInstanceOf(DriveDuplicateError);
  });
});
