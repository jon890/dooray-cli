import { Command } from "commander";
import { wikiPageCommentListCommand } from "./list.js";
import { wikiPageCommentLatestCommand } from "./latest.js";
import { wikiPageCommentGetCommand } from "./get.js";
import { wikiPageCommentAddCommand } from "./add.js";
import { wikiPageCommentEditCommand } from "./edit.js";
import { wikiPageCommentDeleteCommand } from "./delete.js";

/**
 * 업무 댓글(`post comment`) 명령의 구조를 따르지만 멘션·참조 옵션과 첨부 하위 명령은 없다.
 * 위키 댓글의 타입(`WikiComment`)이 업무 댓글과 다르기 때문이다.
 */
export const wikiPageCommentCommand = new Command("comment")
  .description("위키 페이지 댓글 관련 명령");

wikiPageCommentCommand.addCommand(wikiPageCommentListCommand);
wikiPageCommentCommand.addCommand(wikiPageCommentLatestCommand);
wikiPageCommentCommand.addCommand(wikiPageCommentGetCommand);
wikiPageCommentCommand.addCommand(wikiPageCommentAddCommand);
wikiPageCommentCommand.addCommand(wikiPageCommentEditCommand);
wikiPageCommentCommand.addCommand(wikiPageCommentDeleteCommand);
