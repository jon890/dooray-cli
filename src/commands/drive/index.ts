/** 드라이브 명령 나무를 등록한다. */
import { Command } from "commander";
import { driveListCommand } from "./list.js";
import { driveUploadCommand } from "./upload.js";
import { driveDownloadCommand } from "./download.js";
import { driveMkdirCommand } from "./mkdir.js";
import { driveMoveCommand } from "./move.js";
import { driveDeleteCommand } from "./delete.js";
import { driveShareCommand } from "./share.js";
import { driveLinkCommand } from "./link.js";

export const driveCommand = new Command("drive")
  .description("프로젝트·개인 드라이브 파일 조회, 전송 및 정리")
  .addCommand(driveListCommand)
  .addCommand(driveUploadCommand)
  .addCommand(driveDownloadCommand)
  .addCommand(driveMkdirCommand)
  .addCommand(driveMoveCommand)
  .addCommand(driveDeleteCommand)
  .addCommand(driveShareCommand)
  .addCommand(driveLinkCommand);
