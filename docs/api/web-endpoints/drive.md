# 드라이브 웹 경로

경로와 응답은 2026-12-01에 로그인한 브라우저 탭에서 확인했다. 저장된 SESSION 하나를 붙인 Node 조회는 인증에 실패해 웹 CLI의 실제 쓰기는 미검증이다.

| 동작 | 웹 요청 | 사용하는 응답 |
| --- | --- | --- |
| 프로젝트·개인 드라이브 링크 해석 | GET `/v2/wapi/drives/{projectId}` | `result.content.id` |
| 개인 드라이브 조회 | GET `/v2/wapi/drives` | `type: "private"` 항목의 `id` |
| 최상위 폴더 조회 | GET `/v2/wapi/drives/{driveId}/files?type=folder&subTypes=root` | `result.contents` 에서 `subType: "root"` |
| 폴더 목록 | GET `/v2/wapi/drives/{driveId}/files?parentId=&page=&size=` | `result.contents`, `result.totalCount` |
| 메타 조회 | GET `/v2/wapi/drives/{driveId}/files/{fileId}` | `result.content` |
| 파일 업로드 | POST `/drive/v1/uploads/{driveId}?parentId=` | multipart `file` 을 받아 `result.content` 반환 |
| 새 버전 업로드 | POST `/drive/v1/uploads/{driveId}/{fileId}/update` | multipart `file` 을 받아 `result.content.{id, version}` 반환 |
| 다운로드 | GET `/drive/v1/downloads/{driveId}/{fileId}` | 파일 바이트와 `Content-Disposition`. 폴더는 ZIP |
| 폴더 생성 | POST `/v2/wapi/drives/{driveId}/files/{folderId}/create-folder` | `{name}` 을 받아 `result.content.id` 반환 |
| 이동·휴지통 | POST `/v2/wapi/drives/{driveId}/files/{fileId}/move` | `{destinationFileId}` 를 받아 성공 헤더 반환. 휴지통은 목적지가 `"trash"` |
| 영구 삭제 | DELETE `/v2/wapi/drives/{driveId}/files/{fileId}` | 성공 헤더 반환 |
| 사람별 공유 조회 | GET `/v2/wapi/drives/{driveId}/files/{fileId}` | `result.content.users.{to,cc}`, `result.content.me.permissions`, `result.references.organizationMemberMap` |
| 사람별 공유 저장 | PUT `/v2/wapi/drives/{driveId}/files/{fileId}` | `{users:{to,cc}}` 를 받는다. 쓰기는 실측하지 않았다 |
| 드라이브 멤버 | GET `/v2/wapi/drives/{driveId}` | `result.content.members[].organizationMemberId` |

파일·폴더 원소는 공개 API 필드로 옮긴다. 날짜는 UTC로 바꾸고 식별자는 문자열로 낸다. 웹의 생성자·수정자 ID는 각각 `creator.organizationMemberId`, `lastUpdater.organizationMemberId` 로 옮긴다. 웹에서만 온 필드는 출력에서 뺀다.

결과 코드 `-700100` 과 `-15400204`(공유받은 폴더에 권한 없는 업로드, 2026-12-07) 는 권한 오류, `-100201` 은 대상을 찾을 수 없음, `-15100202` 와 `-100202` 는 각각 업로드와 폴더 생성 이름 충돌로 처리한다. 다운로드, 이동, 삭제 전에 드라이브를 지정해야 웹 메타 경로를 부를 수 있다.

사람별 공유(`drive share`)의 경로는 2026-12-11 에 웹 화면 코드와 읽기 호출로 확인했다.

- 공유 대상은 파일 조회 응답의 `users` 에 편집 가능(`to`)과 보기만 가능(`cc`) 목록으로 온다. 원소는 `{type: "member", member: {organizationMemberId}}` 다. 이름과 이메일은 같은 응답의 `references.organizationMemberMap` 에 있다.
- 공유할 수 있는지는 `content.me.permissions` 에 `share` 가 있는지로 본다.
- 웹 공유 창은 저장할 때 두 목록 전체를 같은 꼴로 PUT 본문에 담는다. 다른 파일 필드는 보내지 않는다. 저장 응답의 모양은 쓰지 않고 다시 조회한다. 사용자 결정(2026-12-11)으로 실제 계정의 쓰기 실측은 하지 않았다.
- 드라이브 조회 응답의 `members` 는 개인 드라이브와 프로젝트 드라이브의 driveId 로 받는 것을 확인했다. 큰 프로젝트에서 100명이 왔는데, 그 이상을 잘랐는지는 확인하지 못했다. 그래서 드라이브 멤버 안내는 일부 사람에게 빠질 수 있다. 공유 저장에는 영향이 없다.
- 웹 공유 창은 외부 메일 주소를 빼고 저장하고, 이미 드라이브 멤버인 사람은 넣을지 묻는다. CLI 는 조직에 없는 주소를 받지 않고, 드라이브 멤버는 넣은 뒤 알린다.

공유 링크(`drive link`)의 웹 경로는 2026-12-12 에 웹 화면 코드와 읽기 호출로 확인했다. 쓰기(생성, 삭제)는 사용자 결정(2026-12-11)으로 실측하지 않았다.

| 동작 | 웹 요청 | 사용하는 응답 |
| --- | --- | --- |
| 공유 링크 목록 | GET `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links?valid=&page=&size=` | `result.contents`, `result.totalCount` |
| 공유 링크 생성 | POST `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links` | 배열 본문 `[{scope, expiredAt, part: "file", accessPermission: {restricted: {departmentIds: [], memberIds: []}}}]`. 응답은 쓰지 않는다 |
| 공유 링크 삭제 | DELETE `/v2/wapi/drives/{driveId}/files/{fileId}/shared-links/{linkId}` | 성공 헤더 |

- 웹 목록 원소는 `createOrganizationMemberId`, 경로만 담은 `sharedLink`, `+09:00` 시각을 준다. CLI 는 `creator.organizationMemberId`, 웹 origin 을 붙인 주소, 초 단위 UTC 로 옮긴다. 같은 링크를 공식 API 로 읽어 id 와 주소가 같은 것을 확인했다.
- 웹 화면은 생성 응답을 쓰지 않고 목록을 다시 읽는다. CLI 도 생성 전후의 유효 목록을 비교해 새 링크를 찾는다.
- 공식 목록 원소에는 만료 시각이 없어(공식 문서와 같다) API 키 방식은 링크마다 단건 조회로 채운다.
