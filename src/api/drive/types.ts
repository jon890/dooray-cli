/** 드라이브 명령이 두 인증 방식에서 사용하는 계약과 공개 API 응답 모양이다. */
export interface DriveFile {
  id: string;
  driveId?: string;
  name: string;
  type: "file" | "folder";
  subType?: string | null;
  size?: number | null;
  updatedAt?: string | null;
  createdAt?: string | null;
  version?: number;
  revision?: number;
  mimeType?: string | null;
  hasFolders?: boolean;
  annotations?: unknown;
  parentFile?: { id?: string; path?: string } | null;
  creator?: { organizationMemberId: string } | null;
  lastUpdater?: { organizationMemberId: string } | null;
}

export interface DriveUploadResult {
  id: string;
  version?: number;
}

export interface DriveVersionResult extends DriveUploadResult {
  version: number;
}

export interface DriveClient {
  getDriveByProject(projectId: string): Promise<string>;
  getPrivateDrive(): Promise<string>;
  getRootFolder(driveId: string): Promise<string>;
  getDriveFileMeta(fileId: string, driveId?: string): Promise<DriveFile>;
  listDriveFiles(driveId: string, parentId: string): Promise<DriveFile[]>;
  countDriveChildren(driveId: string, parentId: string): Promise<number>;
  createDriveFolder(driveId: string, parentId: string, name: string): Promise<{ id: string }>;
  moveDriveFile(driveId: string, fileId: string, destinationFileId: string): Promise<void>;
  deleteDriveFile(driveId: string, fileId: string): Promise<void>;
  uploadDriveFile(driveId: string, parentId: string, filePath: string): Promise<DriveUploadResult>;
  uploadDriveFileVersion(driveId: string, fileId: string, filePath: string): Promise<DriveVersionResult>;
  downloadDriveFile(driveId: string, fileId: string): Promise<Response>;
}
