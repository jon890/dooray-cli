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

/** 웹 파일 조회의 공유 대상 원소. 사람은 `{type: "member", member: {organizationMemberId}}` 이고, 그 밖의 원소는 받은 모양 그대로 둔다. */
export type DriveShareEntry = { type?: string; member?: { organizationMemberId?: string } } & Record<string, unknown>;

/** 편집 가능(`to`)과 보기만 가능(`cc`) 목록. 웹 응답 모양 그대로다. */
export interface DriveShareUsers {
  to: DriveShareEntry[];
  cc: DriveShareEntry[];
}

/** 사람별 공유 상태. 공식 API 에 없어 웹 파일 조회에서만 얻는다. */
export interface DriveFileShares {
  type: "file" | "folder";
  users: DriveShareUsers;
  /** 내 권한 목록에 `share` 가 있는지. */
  canShare: boolean;
  /** 조회 응답이 함께 준 멤버의 이름과 이메일. 없는 멤버는 빠진다. */
  members: Record<string, { name: string; email?: string }>;
}

/** 공개 API 클라이언트에서 사람별 공유 호출을 거절하는 문구. */
export const DRIVE_SHARE_WEB_ONLY_MESSAGE =
  "드라이브 사람별 공유는 웹 API 에서만 지원합니다. dooray config set session-cookie - 로 SESSION 쿠키를 저장하세요.";

/** 공식 공유 링크 범위. CLI 의 `member|guest|external` 을 이 값으로 옮긴다. */
export type DriveLinkScope = "member" | "memberAndGuest" | "memberAndGuestAndExternal";

/** 파일 공유 링크. 공개 API 단건 조회의 `result` 모양이고, 목록 응답에 없는 필드는 빠진다. */
export interface DriveSharedLink {
  id: string;
  sharedLink: string;
  scope: string;
  createdAt?: string | null;
  expiredAt?: string | null;
  creator?: { organizationMemberId: string } | null;
}

export interface DriveSharedLinkInput {
  scope: DriveLinkScope;
  /** 오프셋을 붙인 ISO 8601 시각. */
  expiredAt: string;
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
  /** 웹 전용. 파일의 사람별 공유 상태를 읽는다. */
  getDriveFileShares(driveId: string, fileId: string): Promise<DriveFileShares>;
  /** 웹 전용. 두 목록 전체를 파일에 다시 쓴다. */
  updateDriveFileShares(driveId: string, fileId: string, users: DriveShareUsers): Promise<void>;
  /** 웹 전용. 드라이브 멤버의 조직 멤버 id. */
  getDriveMemberIds(driveId: string): Promise<string[]>;
  /** 공유 링크를 만들고 만든 링크 하나를 돌려준다. */
  createDriveSharedLink(driveId: string, fileId: string, input: DriveSharedLinkInput): Promise<DriveSharedLink>;
  /** `valid` 가 false 면 만료된 링크만 받는다. */
  listDriveSharedLinks(driveId: string, fileId: string, valid: boolean): Promise<DriveSharedLink[]>;
  deleteDriveSharedLink(driveId: string, fileId: string, linkId: string): Promise<void>;
}
