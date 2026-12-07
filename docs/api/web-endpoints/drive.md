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

파일·폴더 원소는 공개 API 필드로 옮긴다. 날짜는 UTC로 바꾸고 식별자는 문자열로 낸다. 웹의 생성자·수정자 ID는 각각 `creator.organizationMemberId`, `lastUpdater.organizationMemberId` 로 옮긴다. 웹에서만 온 필드는 출력에서 뺀다.

결과 코드 `-700100` 과 `-15400204`(공유받은 폴더에 권한 없는 업로드, 2026-12-07) 는 권한 오류, `-100201` 은 대상을 찾을 수 없음, `-15100202` 와 `-100202` 는 각각 업로드와 폴더 생성 이름 충돌로 처리한다. 다운로드, 이동, 삭제 전에 드라이브를 지정해야 웹 메타 경로를 부를 수 있다.
