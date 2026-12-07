import { describe, it, expect } from "vitest";
import {
  parseDoorayTaskUrl,
  parseDoorayWikiUrl,
  parseDoorayMailUrl,
  isLikelyDoorayUrl,
  parseDoorayDriveUrl,
} from "./dooray-url.js";

describe("parseDoorayTaskUrl", () => {
  it("정상 URL에서 postId 추출", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/to/1234567890123456789"))
      .toBe("1234567890123456789");
  });
  it("query string 무시", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/to/123?projectScope=from_to_cc"))
      .toBe("123");
  });
  it("hash 무시", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/to/123#section"))
      .toBe("123");
  });
  it("trailing slash 허용", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/to/123/")).toBe("123");
  });
  it("dooray.com 도메인이 아니면 null", () => {
    expect(parseDoorayTaskUrl("https://example.com/task/to/123")).toBeNull();
  });
  it("/task/to/ 경로가 아니면 null", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/wiki/123")).toBeNull();
  });
  it("URL 형식이 아니면 null", () => {
    expect(parseDoorayTaskUrl("my-project/337")).toBeNull();
    expect(parseDoorayTaskUrl("12345")).toBeNull();
  });
  it("/task/<projectId>/<postId> 형 URL 에서 postId 추출", () => {
    expect(parseDoorayTaskUrl("https://example.dooray.com/task/1234567890123456789/9876543210987654321"))
      .toBe("9876543210987654321");
  });
  it("/task/<projectId>/<postId> 형도 query string 무시", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/123/456?ref=foo"))
      .toBe("456");
  });
  it("/task/<projectId>/<postId> 형도 trailing slash 허용", () => {
    expect(parseDoorayTaskUrl("https://x.dooray.com/task/123/456/")).toBe("456");
  });
  it("/task/<projectId>/<postId> 형도 dooray.com 도메인 외 reject", () => {
    expect(parseDoorayTaskUrl("https://example.com/task/123/456")).toBeNull();
  });

  // Issue #83 — 브라우저 '프로젝트 업무 목록 → 업무 열기' URL
  it("/project/tasks/<postId> 에서 postId 추출", () => {
    expect(
      parseDoorayTaskUrl("https://x.dooray.com/project/tasks/1234567890123456789"),
    ).toBe("1234567890123456789");
  });

  it("/project/tasks/<postId> query string 무시", () => {
    expect(
      parseDoorayTaskUrl("https://x.dooray.com/project/tasks/1234567890123456789?workflowIds=a,b,c"),
    ).toBe("1234567890123456789");
  });

  it("/project/tasks/<postId> dooray.com 도메인 외 reject", () => {
    expect(parseDoorayTaskUrl("https://example.com/project/tasks/123")).toBeNull();
  });

  // Issue #83 — /task/{pid}/{id}?workflowIds= 회귀 (TASK_URL_ALT_RE 의 query 무시 확인)
  it("/task/<projectId>/<postId>?workflowIds=a,b,c query 무시 회귀", () => {
    expect(
      parseDoorayTaskUrl(
        "https://x.dooray.com/task/1234567890123456789/9876543210987654321?workflowIds=a,b,c",
      ),
    ).toBe("9876543210987654321");
  });
});

describe("parseDoorayWikiUrl", () => {
  it("표준 wiki URL → {wikiId, pageId}", () => {
    expect(parseDoorayWikiUrl("https://x.dooray.com/wiki/123/456"))
      .toEqual({ wikiId: "123", pageId: "456" });
  });
  it("쿼리 파라미터 무시", () => {
    expect(parseDoorayWikiUrl("https://my-org.dooray.com/wiki/123/456?foo=bar"))
      .toEqual({ wikiId: "123", pageId: "456" });
  });
  it("task URL 은 wiki parser 에서 null", () => {
    expect(parseDoorayWikiUrl("https://x.dooray.com/task/123/456")).toBeNull();
  });
});

describe("parseDoorayMailUrl", () => {
  it("systems 주소에서 mailbox 와 mailId 를 추출한다", () => {
    expect(
      parseDoorayMailUrl("https://x.dooray.com/mail/systems/inbox/1234567890123456789"),
    ).toEqual({ mailbox: "inbox", mailId: "1234567890123456789" });
  });

  it("sent 주소에서 mailbox 와 mailId 를 추출한다", () => {
    expect(
      parseDoorayMailUrl("https://x.dooray.com/mail/systems/sent/1234567890123456789"),
    ).toEqual({ mailbox: "sent", mailId: "1234567890123456789" });
  });

  it("systems 가 없는 주소는 mailbox null 로 반환한다", () => {
    expect(parseDoorayMailUrl("https://x.dooray.com/mail/1234567890123456789"))
      .toEqual({ mailbox: null, mailId: "1234567890123456789" });
  });

  it("systems 폴더 형태가 아니어도 마지막 숫자 구간을 추출한다", () => {
    expect(parseDoorayMailUrl("https://x.dooray.com/mail/systems/1234567890123456789"))
      .toEqual({ mailbox: null, mailId: "1234567890123456789" });
  });

  it("query string, fragment, trailing slash 를 무시한다", () => {
    expect(
      parseDoorayMailUrl("https://x.dooray.com/mail/systems/inbox/1234567890123456789/?foo=bar#baz"),
    ).toEqual({ mailbox: "inbox", mailId: "1234567890123456789" });
  });

  it("dooray.com 도메인이 아니면 null", () => {
    expect(parseDoorayMailUrl("https://example.com/mail/systems/inbox/1234567890123456789"))
      .toBeNull();
  });

  it("mail 경로가 아니면 null", () => {
    expect(parseDoorayMailUrl("https://x.dooray.com/task/to/1234567890123456789"))
      .toBeNull();
  });

  it("업무 URL 을 메일 URL 로 오인하지 않는다", () => {
    expect(parseDoorayMailUrl("https://x.dooray.com/task/to/1234567890123456789"))
      .toBeNull();
  });
});

describe("isLikelyDoorayUrl", () => {
  it("http(s) prefix 인식", () => {
    expect(isLikelyDoorayUrl("https://x.com")).toBe(true);
    expect(isLikelyDoorayUrl("http://x.com")).toBe(true);
  });
  it("URL 아니면 false", () => {
    expect(isLikelyDoorayUrl("my-project")).toBe(false);
    expect(isLikelyDoorayUrl("12345")).toBe(false);
  });
});

describe("parseDoorayDriveUrl", () => {
  it("프로젝트 드라이브 주소는 프로젝트 id 와 폴더 id 를 준다", () => {
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/30/22")).toEqual({ projectId: "30", folderId: "22", shared: false });
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/30")).toEqual({ projectId: "30", folderId: undefined, shared: false });
  });
  it("공유 폴더 화면 주소는 쿼리의 driveId 와 경로의 폴더 id 를 준다", () => {
    const url = "https://x.dooray.com/drive/shared/views/22?fileType=folder&tenantId=1&driveId=20&parentFileId=21&projectId=30";
    expect(parseDoorayDriveUrl(url)).toEqual({ driveId: "20", folderId: "22", projectId: "30", shared: true });
  });
  it("공유 폴더 화면 주소에 driveId 가 없거나 파일 화면이면 폴더 주소로 보지 않는다", () => {
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/shared/views/22?fileType=folder&projectId=30")).toBeNull();
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/shared/views/22?fileType=file&driveId=20")).toBeNull();
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/shared/views/22?driveId=abc")).toBeNull();
  });
  it("공유 폴더 안으로 들어간 주소는 프로젝트 id 와 폴더 id 를 주고 공유 주소로 표시한다", () => {
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/shared/30/22")).toEqual({ projectId: "30", folderId: "22", shared: true });
  });
  it("Dooray 가 아닌 호스트와 다른 화면 주소는 받지 않는다", () => {
    expect(parseDoorayDriveUrl("https://example.com/drive/30/22")).toBeNull();
    expect(parseDoorayDriveUrl("https://x.dooray.com/drive/shared")).toBeNull();
    expect(parseDoorayDriveUrl("https://x.dooray.com/wiki/30/22")).toBeNull();
  });
});
