/** 한 CLI 실행 안에서 멤버·프로젝트 참조를 공유해 불필요한 웹 호출을 줄인다. */
import { WebHttp } from "./http.js";
import { apiPath } from "../api-path.js";
import type { MemberDetail } from "@/api/member/types.js";
import type { Project } from "@/api/project/types.js";
import { project, row } from "./convert.js";

export class WebContext {
  readonly http: WebHttp;
  readonly memberNames = new Map<string, string>();
  readonly memberDetails = new Map<string, MemberDetail>();
  readonly projects = new Map<string, Project>();
  /** 디스크 캐시로 이미 아는 코드. 업무 목록 변환만 쓰고, 프로젝트 단건 캐시를 채우지는 않는다. */
  readonly projectCodes = new Map<string, string>();
  private readonly projectRequests = new Map<string, Promise<Project>>();
  constructor(cookie: string, baseUrl: string, publicApiBaseUrl: string) { this.http = new WebHttp(baseUrl, cookie, publicApiBaseUrl); }
  rememberProjects(projects: Array<{ id: string; code: string }>): void {
    for (const item of projects) this.projectCodes.set(item.id, item.code);
  }
  async project(id: string): Promise<Project> {
    const cached = this.projects.get(id);
    if (cached) return cached;
    const pending = this.projectRequests.get(id);
    if (pending) return pending;
    const request = this.http.request(apiPath`v2/wapi/projects/!${id}`).then((response) => {
      const result = project(row(response.result).content);
      this.projects.set(id, result);
      return result;
    }).finally(() => this.projectRequests.delete(id));
    this.projectRequests.set(id, request);
    return request;
  }
}
