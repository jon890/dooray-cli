import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DriveFile } from "@/api/drive/types.js";
import { DoorayCliError } from "@/utils/errors.js";

const mocks = vi.hoisted(() => ({
  getConfig: vi.fn(),
  createClient: vi.fn(),
  promptDeletion: vi.fn(),
  client: {
    getProjects: vi.fn(),
    getDriveByProject: vi.fn(),
    getPrivateDrive: vi.fn(),
    getRootFolder: vi.fn(),
    getDriveFileMeta: vi.fn(),
    listDriveFiles: vi.fn(),
    uploadDriveFile: vi.fn(),
    uploadDriveFileVersion: vi.fn(),
    downloadDriveFile: vi.fn(),
    createDriveFolder: vi.fn(),
    moveDriveFile: vi.fn(),
    countDriveChildren: vi.fn(),
    deleteDriveFile: vi.fn(),
  },
}));
vi.mock("@/api/dooray-client.js", () => ({ createClient: mocks.createClient }));
vi.mock("@/config/store.js", () => ({ getConfigOrThrow: mocks.getConfig }));
vi.mock("@/utils/delete-confirmation.js", async (importOriginal) => ({
  ...await importOriginal<object>(),
  promptDeletion: mocks.promptDeletion,
}));
vi.mock("@/cache/store.js", () => ({
  getProjects: vi.fn().mockResolvedValue(undefined), setProjects: vi.fn(),
  getPrivateProjects: vi.fn().mockResolvedValue(undefined), setPrivateProjects: vi.fn(),
  isExpired: vi.fn(() => false),
}));

const file: DriveFile = { id: "12", driveId: "20", name: "가.txt", type: "file", size: 4, updatedAt: "2026-12-01T01:00:00Z" };
const folder: DriveFile = { id: "13", driveId: "20", name: "폴더", type: "folder" };
const link = "https://example.dooray.com/drive/30/22";
let stdout: string;
let stderr: string;
let fixtureDir: string;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  stdout = "";
  stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => { stdout += String(chunk); return true; });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => { stderr += String(chunk); return true; });
  mocks.getConfig.mockResolvedValue({ authMode: "api-key" });
  mocks.createClient.mockReturnValue(mocks.client);
  mocks.client.getProjects.mockResolvedValue({ result: [{ code: "project", id: "30" }], totalCount: 1 });
  mocks.client.getDriveByProject.mockResolvedValue("20");
  mocks.client.getPrivateDrive.mockResolvedValue("20");
  mocks.client.getRootFolder.mockResolvedValue("22");
  mocks.client.getDriveFileMeta.mockResolvedValue(file);
  mocks.client.listDriveFiles.mockReset().mockResolvedValue([file, folder]);
  mocks.client.uploadDriveFile.mockReset().mockResolvedValue({ id: "14" });
  mocks.client.uploadDriveFileVersion.mockResolvedValue({ id: "12", version: 1 });
  mocks.client.downloadDriveFile.mockImplementation(async () => new Response("data"));
  mocks.client.createDriveFolder.mockReset().mockResolvedValue({ id: "14" });
  mocks.client.moveDriveFile.mockReset().mockResolvedValue(undefined);
  mocks.client.countDriveChildren.mockReset().mockResolvedValue(2);
  mocks.client.deleteDriveFile.mockReset().mockResolvedValue(undefined);
  mocks.promptDeletion.mockReset().mockResolvedValue(false);
  fixtureDir = await mkdtemp(join(tmpdir(), "drive-command-"));
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(fixtureDir, { recursive: true, force: true });
});

describe("drive mkdir", () => {
  it("웹 링크의 폴더에 새 폴더를 만들고 공개 API 형식으로 출력한다", async () => {
    mocks.getConfig.mockResolvedValue({ authMode: "web" });
    await run("mkdir", link, "새 폴더", "--json");
    expect(mocks.client.createDriveFolder).toHaveBeenCalledWith("20", "22", "새 폴더");
    expect(JSON.parse(stdout)).toEqual({ id: "14" });
  });

  it("같은 이름 폴더를 새로 만들지 않는다", async () => {
    await expect(run("mkdir", "--private", "폴더".normalize("NFD"))).rejects.toMatchObject({
      exitCode: 3, message: expect.stringContaining("13"),
    });
    expect(mocks.client.createDriveFolder).not.toHaveBeenCalled();
  });

  it("목록 조회 뒤 생긴 충돌도 기존 ID를 알려 준다", async () => {
    mocks.client.listDriveFiles.mockResolvedValueOnce([]).mockResolvedValueOnce([folder]);
    mocks.client.createDriveFolder.mockImplementationOnce(async () => {
      const { DriveDuplicateError } = await import("@/api/drive/shared.js");
      throw new DriveDuplicateError();
    });
    await expect(run("mkdir", "--private", "폴더")).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("13") });
  });
});

describe("drive move", () => {
  beforeEach(() => {
    mocks.client.getDriveFileMeta.mockImplementation(async (id) => id === "13" ? folder : file);
  });

  it("드라이브 없이 이동하며 새 이름에는 --new-version 이 있어도 일반 이동한다", async () => {
    mocks.client.listDriveFiles.mockResolvedValue([]);
    await run("move", "12", "--to", "13", "--new-version", "--json");
    expect(mocks.client.getDriveFileMeta.mock.calls).toEqual([["12", undefined], ["13", "20"]]);
    expect(mocks.client.moveDriveFile).toHaveBeenCalledWith("20", "12", "13");
    expect(JSON.parse(stdout)).toEqual({ id: "12", destinationFileId: "13" });
  });

  it("이름 충돌은 기본으로 막고 새 버전 합치기는 목적지 ID와 버전을 출력한다", async () => {
    const existing = { ...file, id: "15", name: file.name.toUpperCase(), version: 0 };
    mocks.client.listDriveFiles.mockResolvedValue([existing]);
    await expect(run("move", "12", "--to", "13")).rejects.toMatchObject({
      exitCode: 3, message: expect.stringMatching(/15.*--new-version/),
    });
    expect(mocks.client.moveDriveFile).not.toHaveBeenCalled();
    mocks.client.listDriveFiles.mockResolvedValueOnce([existing]).mockResolvedValueOnce([{ ...existing, version: 1 }]);
    await run("move", "12", "--to", "13", "--private", "--new-version", "--json");
    expect(mocks.client.moveDriveFile).toHaveBeenCalledWith("20", "12", "13");
    expect(JSON.parse(stdout)).toEqual({ id: "15", version: 1 });
  });

  it("폴더나 여러 후보와 겹치거나 목적지가 없으면 이동하지 않는다", async () => {
    mocks.client.listDriveFiles.mockResolvedValue([{ ...folder, id: "15", name: file.name }]);
    await expect(run("move", "12", "--to", "13", "--new-version")).rejects.toMatchObject({ exitCode: 3 });
    mocks.client.listDriveFiles.mockResolvedValue([{ ...file, id: "15" }, { ...file, id: "16" }]);
    await expect(run("move", "12", "--to", "13", "--new-version")).rejects.toMatchObject({ exitCode: 3 });
    mocks.client.getDriveFileMeta.mockImplementation(async (id) => {
      if (id === "99") throw new DoorayCliError("목적지 폴더를 찾을 수 없습니다.", 1);
      return file;
    });
    await expect(run("move", "12", "--to", "99")).rejects.toMatchObject({ exitCode: 1 });
    expect(mocks.client.moveDriveFile).not.toHaveBeenCalled();
  });
});

describe("drive delete", () => {
  beforeEach(() => {
    vi.stubGlobal("process", Object.create(process, {
      stdin: { value: { isTTY: false }, writable: true },
    }));
  });

  it("non-TTY에서 확인이 없으면 설정 조회 전에 중단한다", async () => {
    await expect(run("delete", "12", "--permanent")).rejects.toMatchObject({ exitCode: 3 });
    expect(mocks.getConfig).not.toHaveBeenCalled();
    expect(mocks.client.moveDriveFile).not.toHaveBeenCalled();
    expect(mocks.client.deleteDriveFile).not.toHaveBeenCalled();
  });

  it("TTY에서 폴더의 항목 수와 영구 삭제 범위를 알리고 거절하면 중단한다", async () => {
    Object.assign(process.stdin, { isTTY: true });
    mocks.client.getDriveFileMeta.mockResolvedValue(folder);
    await run("delete", "13", "--private", "--permanent");
    expect(mocks.client.countDriveChildren).toHaveBeenCalledWith("20", "13");
    expect(mocks.promptDeletion).toHaveBeenCalledWith(expect.stringMatching(/폴더와 그 안의 모든 항목\(바로 아래 2개\).*영구 삭제/));
    expect(mocks.client.moveDriveFile).not.toHaveBeenCalled();
    expect(mocks.client.deleteDriveFile).not.toHaveBeenCalled();
    expect(stderr).toContain("취소되었습니다.");
  });

  it("확인 후 파일을 휴지통으로 보내고 휴지통 상태를 출력한다", async () => {
    Object.assign(process.stdin, { isTTY: true });
    mocks.promptDeletion.mockResolvedValue(true);
    await run("delete", "12", "--json");
    expect(mocks.promptDeletion).toHaveBeenCalledWith(expect.stringMatching(/가\.txt.*휴지통/));
    expect(mocks.client.moveDriveFile).toHaveBeenCalledWith("20", "12", "trash");
    expect(mocks.client.deleteDriveFile).not.toHaveBeenCalled();
    expect(JSON.parse(stdout)).toEqual({ id: "12", trashed: true, permanent: false });
  });

  it("드라이브 없는 메타에서 ID를 찾고, 휴지통에 있는 파일은 바로 영구 삭제한다", async () => {
    mocks.client.getDriveFileMeta.mockResolvedValueOnce(file).mockResolvedValueOnce({
      ...file, parentFile: { path: "trash" },
    });
    await run("delete", "12", "-y", "--permanent", "--json");
    expect(mocks.client.getDriveFileMeta.mock.calls).toEqual([["12", undefined], ["12", "20"]]);
    expect(mocks.client.moveDriveFile).not.toHaveBeenCalled();
    expect(mocks.client.deleteDriveFile).toHaveBeenCalledWith("20", "12");
    expect(JSON.parse(stdout)).toEqual({ id: "12", trashed: false, permanent: true });
  });

  it("휴지통 이동 뒤 영구 삭제가 거부되면 권한 오류와 휴지통 상태를 알린다", async () => {
    mocks.client.deleteDriveFile.mockImplementationOnce(async () => {
      const { DoorayCliError } = await import("@/utils/errors.js");
      throw new DoorayCliError("No access authority.", 2);
    });
    await expect(run("delete", "12", "--private", "--yes", "--permanent")).rejects.toMatchObject({
      exitCode: 2, message: expect.stringMatching(/휴지통으로 옮겼고 영구 삭제는 실패.*No access authority/),
    });
    expect(mocks.client.moveDriveFile).toHaveBeenCalledBefore(mocks.client.deleteDriveFile);
    expect(stdout).toBe("");
  });
});

it.each([["move", "--to", "13"], ["delete", "--yes"]])("웹 %s 는 드라이브 지정이 필요하다", async (command, ...options) => {
  mocks.getConfig.mockResolvedValue({ authMode: "web" });
  await expect(run(command, "12", ...options)).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("드라이브를 지정") });
  expect(mocks.createClient).not.toHaveBeenCalled();
});

async function run(...args: string[]) {
  // Commander 명령 객체의 옵션 상태를 호출 사이에 공유하지 않는다.
  vi.resetModules();
  const { driveCommand } = await import("./index.js");
  const program = new Command().option("--json").option("--quiet").addCommand(driveCommand).exitOverride();
  await program.parseAsync(["drive", ...args], { from: "user" });
}

describe("drive list", () => {
  it("프로젝트 코드와 폴더 링크로 같은 목록을 내고 링크에 덧붙인 옵션을 경고한다", async () => {
    await run("list", "project", "--folder", "22", "--json");
    const projectList = stdout;
    stdout = "";
    await run("list", link, "--folder", "99", "--private", "--json");
    expect(stdout).toBe(projectList);
    expect(JSON.parse(stdout)).toEqual([file, folder]);
    expect(stderr).toContain("--folder, --private");
    expect(mocks.client.getDriveByProject.mock.calls).toEqual([["30"], ["30"]]);
    expect(mocks.client.listDriveFiles.mock.calls).toEqual([["20", "22"], ["20", "22"]]);
    expect(mocks.client.getPrivateDrive).not.toHaveBeenCalled();
  });

  it("개인 드라이브 최상위와 출력 모드를 지원한다", async () => {
    await run("list", "--private");
    for (const label of ["종류", "이름", "크기", "수정 시각", "ID", "가.txt", "폴더"]) expect(stdout).toContain(label);
    expect(mocks.client.getRootFolder).toHaveBeenCalledWith("20");
    stdout = "";
    await run("list", "--private", "--quiet");
    expect(stdout).toBe("12\n13\n");
    stdout = "";
    mocks.client.listDriveFiles.mockResolvedValue([]);
    await run("list", "--private");
    expect(stdout).toBe("폴더가 비어 있습니다.\n");
  });

  it("프로젝트 오류와 서로 충돌하는 대상 입력을 거절한다", async () => {
    await expect(run("list", "missing")).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("프로젝트를 찾을 수 없습니다") });
    await expect(run("list", "project", "--private")).rejects.toMatchObject({ exitCode: 3 });
    await expect(run("list", "https://example.com/drive/30/22")).rejects.toMatchObject({ exitCode: 3 });
    await expect(run("list")).rejects.toMatchObject({ exitCode: 3 });
    expect(mocks.client.listDriveFiles).not.toHaveBeenCalled();
  });
});

describe("공유받은 폴더 주소", () => {
  const view = "https://example.dooray.com/drive/shared/views/22?fileType=folder&tenantId=1&driveId=20&parentFileId=21&projectId=30";

  it("공유 폴더 화면 주소의 driveId 를 그대로 써서 프로젝트 조회 없이 목록과 업로드를 한다", async () => {
    await run("list", view, "--json");
    expect(JSON.parse(stdout)).toEqual([file, folder]);
    await run("upload", view, "--file", "new.txt", "--quiet");
    expect(mocks.client.getDriveByProject).not.toHaveBeenCalled();
    expect(mocks.client.listDriveFiles.mock.calls[0]).toEqual(["20", "22"]);
    expect(mocks.client.uploadDriveFile).toHaveBeenCalledWith("20", "22", "new.txt");
  });

  it("웹 방식에서도 공유 폴더 화면 주소로 프로젝트 조회 없이 목록을 읽는다", async () => {
    mocks.getConfig.mockResolvedValue({ authMode: "web" });
    await run("list", view, "--quiet");
    expect(stdout).toBe("12\n13\n");
    expect(mocks.client.getDriveByProject).not.toHaveBeenCalled();
  });

  it("driveId 없는 공유 폴더 주소는 프로젝트로 드라이브를 찾는다", async () => {
    await run("list", "https://example.dooray.com/drive/shared/30/22", "--json");
    expect(mocks.client.getDriveByProject).toHaveBeenCalledWith("30");
    expect(mocks.client.listDriveFiles).toHaveBeenCalledWith("20", "22");
  });

  it("프로젝트 드라이브 조회가 권한으로 막히면 공유 폴더 화면 주소를 넘기라고 알린다", async () => {
    // run() 이 모듈을 다시 읽으므로 오류 클래스도 호출 시점에 가져와야 instanceof 가 맞는다.
    mocks.client.getDriveByProject.mockImplementation(async () => {
      const { DriveForbiddenError } = await import("@/api/drive/shared.js");
      throw new DriveForbiddenError("프로젝트 드라이브 조회 실패 (403): No access authority.");
    });
    for (const target of ["https://example.dooray.com/drive/shared/30/22", "project"]) {
      await expect(run("list", target, "--folder", "22")).rejects.toMatchObject({
        exitCode: 2,
        message: expect.stringMatching(/No access authority[\s\S]*driveId 가 담긴 화면 주소/),
      });
    }
    expect(mocks.client.listDriveFiles).not.toHaveBeenCalled();
  });

  it("프로젝트 드라이브 조회의 권한 외 오류는 안내를 덧붙이지 않고 그대로 낸다", async () => {
    mocks.client.getDriveByProject.mockRejectedValue(new DoorayCliError("프로젝트 드라이브 조회 실패 (500)", 1));
    await expect(run("list", "https://example.dooray.com/drive/shared/30/22")).rejects.toMatchObject({
      exitCode: 1, message: "프로젝트 드라이브 조회 실패 (500)",
    });
  });
});

describe("drive upload", () => {
  it("새 이름이면 --new-version 을 줘도 새 파일을 만들고 ID를 출력한다", async () => {
    await run("upload", link, "--file", "new.txt", "--new-version", "--quiet");
    expect(mocks.client.uploadDriveFile).toHaveBeenCalledWith("20", "22", "new.txt");
    expect(mocks.client.uploadDriveFileVersion).not.toHaveBeenCalled();
    expect(stdout).toBe("14\n");
  });

  it("NFD와 대소문자 차이를 같은 이름으로 여기고 기존 파일의 새 버전만 올린다", async () => {
    const local = "가.TXT".normalize("NFD");
    await expect(run("upload", "--private", local)).rejects.toMatchObject({ exitCode: 3, message: expect.stringMatching(/12.*--new-version/) });
    expect(mocks.client.uploadDriveFile).not.toHaveBeenCalled();
    await run("upload", "--private", local, "--new-version", "--json");
    expect(mocks.client.uploadDriveFileVersion).toHaveBeenCalledWith("20", "12", local);
    expect(JSON.parse(stdout)).toEqual({ id: "12", version: 1 });
  });

  it("같은 이름 폴더와 여러 후보는 새 버전도 막는다", async () => {
    await expect(run("upload", "--private", folder.name, "--new-version")).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("13") });
    mocks.client.listDriveFiles.mockResolvedValue([file, { ...file, id: "14" }]);
    await expect(run("upload", "--private", file.name, "--new-version")).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("12, 14") });
    expect(mocks.client.uploadDriveFileVersion).not.toHaveBeenCalled();
  });

  it("쓰기 직전 생긴 충돌을 다시 읽고 기존 파일에는 쓰지 않는다", async () => {
    mocks.client.listDriveFiles.mockResolvedValueOnce([]).mockResolvedValueOnce([file]);
    mocks.client.uploadDriveFile.mockImplementationOnce(async () => {
      const { DriveDuplicateError } = await import("@/api/drive/shared.js");
      throw new DriveDuplicateError();
    });
    await expect(run("upload", "--private", file.name, "--new-version")).rejects.toMatchObject({ exitCode: 3, message: expect.stringMatching(/12.*--new-version/) });
    expect(mocks.client.listDriveFiles).toHaveBeenCalledTimes(2);
    expect(mocks.client.uploadDriveFileVersion).not.toHaveBeenCalled();
  });
});

describe("drive download", () => {
  it("파일 ID로 조회하고 저장한 파일과 메타를 출력한다", async () => {
    const path = join(fixtureDir, "subdir", "download.txt");
    await run("download", "12", "-o", fixtureDir, "--output-file", path, "--json");
    expect(mocks.client.getDriveFileMeta).toHaveBeenCalledWith("12", undefined);
    expect(mocks.client.downloadDriveFile).toHaveBeenCalledWith("20", "12");
    expect(await readFile(path, "utf8")).toBe("data");
    expect(JSON.parse(stdout)).toEqual({ path, file });
    expect(stderr).toMatch(/--output\s+는 무시/);
  });

  it("헤더에 파일명이 없는 폴더는 메타 이름의 ZIP으로 저장한다", async () => {
    mocks.client.getDriveFileMeta.mockResolvedValue(folder);
    await run("download", "--private", "13", "-o", fixtureDir, "--quiet");
    expect(mocks.client.getDriveFileMeta).toHaveBeenCalledWith("13", "20");
    expect(stdout).toBe(join(fixtureDir, "폴더.zip") + "\n");
  });

  it("웹 모드에서는 파일 ID만 주면 API를 부르기 전에 거절한다", async () => {
    mocks.getConfig.mockResolvedValue({ authMode: "web" });
    await expect(run("download", "12")).rejects.toMatchObject({ exitCode: 3, message: expect.stringContaining("드라이브를 지정") });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
