import { describe, it, expect } from "vitest";
import {
  extractAttachmentFileIds,
  extractAttachmentReferences,
  findDroppedAttachments,
} from "./attachment-check.js";

describe("extractAttachmentReferences", () => {
  it("이미지와 일반 링크의 라벨을 캡처", () => {
    expect(extractAttachmentReferences("![이미지](/files/image-1) [문서](/files/doc-1)"))
      .toEqual([
        { id: "image-1", label: "이미지" },
        { id: "doc-1", label: "문서" },
      ]);
  });

  it("같은 id는 첫 라벨만 유지", () => {
    expect(extractAttachmentReferences("[첫 번째](/files/file-1) [두 번째](/files/file-1)"))
      .toEqual([{ id: "file-1", label: "첫 번째" }]);
  });

  it("라벨이 없으면 빈 문자열을 유지", () => {
    expect(extractAttachmentReferences("![](/files/file-1)"))
      .toEqual([{ id: "file-1", label: "" }]);
  });
});

describe("extractAttachmentFileIds", () => {
  it("인라인 이미지 markdown 에서 id 추출", () => {
    expect(extractAttachmentFileIds("text ![](/files/123) more"))
      .toEqual(new Set(["123"]));
  });
  it("일반 링크 markdown 에서도 id 추출", () => {
    expect(extractAttachmentFileIds("[file](/files/abc-456)"))
      .toEqual(new Set(["abc-456"]));
  });
  it("여러 attachment 동시 추출", () => {
    expect(extractAttachmentFileIds("![](/files/1) ![alt](/files/2) [a](/files/3)"))
      .toEqual(new Set(["1", "2", "3"]));
  });
  it("attachment 가 없으면 빈 Set", () => {
    expect(extractAttachmentFileIds("plain text without files")).toEqual(new Set());
  });
  it("/files/ prefix 없는 경로는 무시", () => {
    expect(extractAttachmentFileIds("![](/uploads/123) [x](/other/456)"))
      .toEqual(new Set());
  });
  it("query string / fragment 가 붙어도 id 만 추출", () => {
    expect(extractAttachmentFileIds("![](/files/abc?dl=1) [x](/files/def#frag)"))
      .toEqual(new Set(["abc", "def"]));
  });
  it("위키 형태 /wikis/<n>/files/<id> 에서도 id 추출", () => {
    expect(extractAttachmentFileIds("![a.png](/wikis/100/files/200) [b](/wikis/100/files/300?dl=1)"))
      .toEqual(new Set(["200", "300"]));
  });
  it("dooray://<orgId>/files/<id> 링크에서도 라벨과 id 추출 (Issue #272)", () => {
    expect(extractAttachmentReferences("[a.html](dooray://1234/files/200) ![b.png](/files/300)"))
      .toEqual([{ id: "200", label: "a.html" }, { id: "300", label: "b.png" }]);
  });
  it("dooray:// 의 파일 외 링크는 무시", () => {
    expect(extractAttachmentFileIds("[t](dooray://1234/tasks/200) [m](dooray://1234/members/300)"))
      .toEqual(new Set());
  });
  it("/wikis/ 뒤에 /files/ 가 바로 오지 않는 경로는 무시", () => {
    expect(extractAttachmentFileIds("[x](/wikis/100/pages/200) [y](/wikis/files/300)"))
      .toEqual(new Set());
  });
});

describe("findDroppedAttachments", () => {
  it("이전 본문에 있고 새 본문에 없으면 dropped", () => {
    const dropped = findDroppedAttachments(
      "old ![](/files/1)",
      "new content",
      [{ id: "1", name: "img.png" }],
    );
    expect(dropped).toEqual([{ id: "1", name: "img.png" }]);
  });
  it("이전 본문에 reference 가 없었으면 dropped 아님 (non-inline 첨부)", () => {
    const dropped = findDroppedAttachments(
      "old text",
      "new text",
      [{ id: "1", name: "doc.pdf" }],
    );
    expect(dropped).toEqual([]);
  });
  it("새 본문에 그대로 있으면 dropped 아님", () => {
    const dropped = findDroppedAttachments(
      "![](/files/1)",
      "modified ![](/files/1)",
      [{ id: "1" }],
    );
    expect(dropped).toEqual([]);
  });
});
