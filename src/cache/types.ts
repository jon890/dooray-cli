/**
 * 캐시 파일에 담는 값의 타입과 TTL 이다. 파일 경로와 쓰기 규칙은 `store.ts` 가 갖는다.
 *
 * TTL 은 그 엔티티가 바뀌는 빈도로 정한다 (ADR-004). 값마다의 근거는 상수 옆에 적는다.
 */
export const PROJECTS_TTL_MS = 3_600_000; // 1h — 자주 바뀌지 않지만 새 프로젝트가 생길 수 있다
export const MEMBERS_TTL_MS = 3_600_000; // 1h — 팀원 추가·변경을 반영해야 한다
export const WORKFLOWS_TTL_MS = 86_400_000; // 24h — 프로젝트를 만든 뒤에는 거의 고정이다
export const ME_TTL_MS = 86_400_000; // 24h — 거의 바뀌지 않는다

export interface CacheEntry<T> {
  /** ISO 8601. TTL 은 이 시각부터 잰다. */
  updatedAt: string;
  data: T;
}

export interface CachedMe {
  /** organizationMemberId */
  id: string;
  /** `/common/v1/members/me` 에서 조회한다 */
  name: string;
  /** `defaultOrganization.id`. 응답에 없으면 캐시하지 않고 오류로 끝낸다 */
  orgId: string;
}

/** `projects.json` 과 개인 프로젝트 목록인 `projects-private.json` 이 같은 모양과 TTL 을 쓴다. */
export interface CachedProject {
  id: string;
  /** resolver 가 사람이 쓴 이름과 맞추는 키 */
  code: string;
  /** `project.wiki.id`. 위키 resolver 가 쓴다. 위키가 없으면 비어 있다 */
  wikiId?: string;
}

export interface CachedMember {
  organizationMemberId: string;
  /** `/common/v1/members/{id}` 에서 조회한다 */
  name: string;
}

export interface CachedWorkflow {
  id: string;
  /** resolver 가 사람이 쓴 이름과 맞추는 키 */
  name: string;
  class: "backlog" | "registered" | "working" | "closed";
  order?: number;
}

export const TAGS_TTL_MS = 86_400_000;       // 24h — 태그 추가·변경과 필수 그룹 정책 변경이 드물다
export const MILESTONES_TTL_MS = 86_400_000; // 24h — 분기·스프린트 단위로 더해진다
export const RESOLVER_FETCH_PAGE_SIZE = 100;

/**
 * `post create` 와 `post edit` 가 태그 옵션을 보내기 전에 검증하는 데 쓴다.
 *
 * 태그 그룹 목록을 주는 API 경로가 없어 그룹 정보는 태그의 `tagGroup` 필드에서 만든다.
 * 그래서 태그가 하나도 없는 그룹은 이 캐시에 나타나지 않는다 (ADR-041).
 */
export interface CachedTag {
  id: string;
  name: string;
  color: string;                 // 태그 색상 (hex, 예: "ffcedd")
  groupId: string | null;        // tagGroup.id (null이면 미소속)
  groupName: string | null;
  groupMandatory: boolean;       // mandatory 검증에 필요
  groupSelectOne: boolean;       // selectOne 검증에 필요
}

/** `post create --milestone` 의 이름을 id 로 바꾸는 데 쓴다. */
export interface CachedMilestone {
  id: string;
  name: string;
}

export const MEMBER_GROUPS_TTL_MS = 86_400_000; // 24h — 그룹 구성이 드물게 바뀐다

/**
 * `--mention-group` 의 code 를 id 로 바꾸는 데 쓴다.
 * 그룹 멘션은 멤버와 다른 endpoint 를 써서 멤버 캐시와 따로 둔다.
 */
export interface CachedMemberGroup {
  id: string;
  code?: string;  // optional — 실제 API 응답에서 누락 케이스 존재 (ADR-026)
}

export const WIKIS_TTL_MS = 86_400_000; // 24h — wiki home은 거의 불변

/** 파일 하나가 위키 전체를 담는다. `wiki page create` 에 부모를 주지 않으면 여기서 홈 페이지를 찾는다. */
export interface CachedWiki {
  /** wikiId */
  id: string;
  projectId: string;
  name: string;
  homePageId: string;
}

export const TEMPLATES_TTL_MS = 86_400_000; // 24h — 템플릿은 드물게 바뀐다 (ADR-027)

/**
 * 목록 응답에는 본문이 없어 id 와 이름만 담는다.
 * 본문과 치환 결과는 `--template` 을 쓸 때 단건 조회로 받는다.
 */
export interface CachedTemplate {
  id: string;
  templateName: string;
}
