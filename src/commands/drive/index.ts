/** 드라이브 명령 나무를 등록한다. */
import { Command } from "commander";
import { driveListCommand } from "./list.js";
import { driveUploadCommand } from "./upload.js";
import { driveDownloadCommand } from "./download.js";

export const driveCommand = new Command("drive")
  .description("프로젝트·개인 드라이브 파일 조회 및 전송")
  .addCommand(driveListCommand)
  .addCommand(driveUploadCommand)
  .addCommand(driveDownloadCommand);
