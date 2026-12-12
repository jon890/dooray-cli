/**
 * `drive share add|remove|list` — 드라이브 파일을 조직 안의 사람에게 보기·편집 권한으로 공유하고, 빼고, 확인한다.
 * 공식 API 에 없는 기능이라 저장된 웹 세션을 쓴다(ADR-081). 경로와 실측은 docs/api/web-endpoints/drive.md 가 갖는다.
 */
import { Command } from "commander";
import type { DoorayClient } from "@/api/dooray-client.js";
import type { DriveFileShares, DriveShareUsers } from "@/api/drive/types.js";
import { runWebOnlyCommand } from "@/commands/web-support.js";
import { printDriveShares } from "@/formatters/drive.js";
import { printJson, printQuiet, type OutputOptions } from "@/formatters/table.js";
import { resolveShareMember, type ShareMember } from "@/resolvers/member.js";
import { DoorayCliError } from "@/utils/errors.js";
import { EXIT_API_ERROR, EXIT_AUTH_ERROR, EXIT_PARAM_ERROR } from "@/utils/exit-codes.js";
import { sanitizeForTerminal } from "@/utils/sanitize.js";
import { startSpinner, stopSpinner } from "@/utils/spinner.js";
import { planShareChange, type ShareChange, type ShareRequest, type ShareRole } from "./share-plan.js";
import { driveFileArgs, driveTarget } from "./target.js";

interface ShareOptions {
  private?: boolean;
  editor?: string[];
  viewer?: string[];
  member?: string[];
}

const collect = (value: string, previous: string[] = []) => [...previous, value];
const ROLE_LABEL: Record<ShareRole, string> = { editor: "편집", viewer: "보기" };
const TARGET_REQUIRED = "프로젝트 코드, 드라이브 링크 또는 --private 로 드라이브를 지정하세요. 공유 명령은 파일 id 만으로 드라이브를 찾을 수 없습니다.";

const WEB_HELP = [
  "",
  "공식 API 에 사람별 공유가 없어 웹 경로와 저장된 SESSION 쿠키를 씁니다. auth-mode 가 api-key 여도 같습니다.",
  "쿠키가 없거나 만료되면 dooray config set session-cookie - 로 저장하세요.",
  "드라이브는 프로젝트 코드, 드라이브 링크 또는 --private 로 지정합니다.",
  "사람은 이름(정확일치 우선, 없으면 부분일치), 이메일(@ 포함), 멤버 id 로 지정합니다.",
];

function label(member: ShareMember | undefined, id: string): string {
  if (!member) return id;
  return sanitizeForTerminal(member.email ? `${member.name} <${member.email}>` : member.name || id);
}

/** 설정을 읽기 전에 드라이브 지정을 확인한다. 웹에는 파일 id 만으로 드라이브를 찾는 경로가 없다. */
function requireTarget(target: string | undefined, opts: ShareOptions): void {
  if (!target && !opts.private) throw new DoorayCliError(TARGET_REQUIRED, EXIT_PARAM_ERROR);
}

async function loadShares(client: DoorayClient, fileId: string, target: string | undefined, opts: ShareOptions, useProjectCache: boolean) {
  const { driveId } = await driveTarget(client, { target, private: opts.private, web: !useProjectCache });
  return { driveId, shares: await client.getDriveFileShares(driveId, fileId) };
}

function assertWritable(shares: DriveFileShares): void {
  if (shares.type === "folder") {
    throw new DoorayCliError("폴더는 사람별 공유를 지원하지 않습니다. 파일 id 를 지정하세요.", EXIT_PARAM_ERROR);
  }
  if (!shares.canShare) throw new DoorayCliError("이 파일을 공유할 권한이 없습니다.", EXIT_AUTH_ERROR);
}

async function resolveAll(client: DoorayClient, inputs: string[]): Promise<Map<string, ShareMember>> {
  const resolved = new Map<string, ShareMember>();
  // 하나라도 못 찾으면 여기서 던져 저장까지 가지 않는다(스펙 DECISION9).
  for (const input of new Set(inputs)) resolved.set(input, await resolveShareMember(client, input));
  return resolved;
}

function changeLine(change: ShareChange, who: string): string {
  if (change.kind === "added") return `${ROLE_LABEL[change.role]} 공유: ${who}`;
  if (change.kind === "moved") return `${ROLE_LABEL[change.from]}에서 ${ROLE_LABEL[change.role]}(으)로: ${who}`;
  return `공유 해제(${ROLE_LABEL[change.from]}): ${who}`;
}

/** 저장하고 저장 뒤 상태를 다시 읽는다. 다시 읽기만 실패하면 저장은 됐다고 알린다. */
async function save(client: DoorayClient, driveId: string, fileId: string, users: DriveShareUsers): Promise<DriveShareUsers> {
  await client.updateDriveFileShares(driveId, fileId, users);
  try {
    return (await client.getDriveFileShares(driveId, fileId)).users;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const code = error instanceof DoorayCliError ? error.exitCode : EXIT_API_ERROR;
    throw new DoorayCliError(`공유는 저장했고 저장 뒤 상태를 읽지 못했습니다: ${detail}`, code, { cause: error });
  }
}

async function warnDriveMembers(client: DoorayClient, driveId: string, ids: string[], names: Map<string, ShareMember>): Promise<void> {
  if (ids.length === 0) return;
  let driveMembers: string[];
  try {
    driveMembers = await client.getDriveMemberIds(driveId);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    process.stderr.write(`경고: 드라이브 멤버를 확인하지 못했습니다: ${detail}\n`);
    return;
  }
  for (const id of ids) {
    if (driveMembers.includes(id)) process.stderr.write(`이미 드라이브 멤버라 접근할 수 있다: ${label(names.get(id), id)}\n`);
  }
}

async function runChange(command: Command, fileId: string, target: string | undefined, request: (byInput: Map<string, ShareMember>) => ShareRequest, inputs: string[]) {
  const output = command.optsWithGlobals() as OutputOptions;
  const result = await runWebOnlyCommand(command, async (client, useProjectCache) => {
    startSpinner("공유 상태 확인 중...");
    try {
      const { driveId, shares } = await loadShares(client, fileId, target, command.opts(), useProjectCache);
      assertWritable(shares);
      const byInput = await resolveAll(client, inputs);
      const plan = planShareChange(shares.users, request(byInput));
      const users = plan.changes.length ? await save(client, driveId, fileId, plan.users) : shares.users;
      const byId = new Map([...byInput.values()].map((m) => [m.id, m]));
      stopSpinner(true, plan.changes.length ? "공유 저장 완료" : "바꿀 것이 없습니다");
      const added = plan.changes.filter((c) => c.kind !== "removed").map((c) => c.id);
      await warnDriveMembers(client, driveId, added, byId);
      return { plan, users, byId };
    } catch (error) {
      stopSpinner(false);
      throw error;
    }
  }, { sessionErrorInWebMode: true });

  const { plan, users, byId } = result;
  for (const id of plan.unchanged) process.stderr.write(`이미 공유됨: ${label(byId.get(id), id)}\n`);
  for (const id of plan.notShared) process.stderr.write(`공유되지 않음: ${label(byId.get(id), id)}\n`);
  if (output.json) printJson(users);
  else if (output.quiet) { if (plan.changes.length) printQuiet(plan.changes.map((c) => c.id)); }
  else for (const change of plan.changes) process.stdout.write(`${changeLine(change, label(byId.get(change.id), change.id))}\n`);
}

const shareAddCommand = new Command("add")
  .description("파일을 조직 안의 사람에게 보기 또는 편집 권한으로 공유한다. 이미 다른 권한이면 그 권한으로 옮긴다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크 (--private 면 파일 ID 하나)")
  .argument("[fileId]", "드라이브를 지정할 때 파일 ID")
  .option("--private", "개인 드라이브")
  .option("--editor <사람>", "편집 권한으로 공유할 사람 (반복 가능)", collect)
  .option("--viewer <사람>", "보기 권한으로 공유할 사람 (반복 가능)", collect)
  .addHelpText("after", [
    ...WEB_HELP,
    "--editor 는 웹 오피스로 여는 문서면 편집 권한, 그 밖의 파일이면 이름 바꾸기 권한입니다.",
    "",
    "예:",
    "  dooray drive share add <project> <fileId> --viewer 홍길동",
    "  dooray drive share add <fileId> --private --editor user@example.com --viewer 김철수",
  ].join("\n"))
  .action(async (first: string, second: string | undefined, opts: ShareOptions, command: Command) => {
    const { target, fileId } = driveFileArgs(first, second);
    const editors = opts.editor ?? [];
    const viewers = opts.viewer ?? [];
    if (editors.length === 0 && viewers.length === 0) {
      throw new DoorayCliError("--editor 또는 --viewer 로 공유할 사람을 지정하세요.", EXIT_PARAM_ERROR);
    }
    const same = editors.filter((v) => viewers.includes(v));
    if (same.length) throw new DoorayCliError(`같은 사람을 --editor 와 --viewer 에 함께 줄 수 없습니다: ${same.map(sanitizeForTerminal).join(", ")}`, EXIT_PARAM_ERROR);
    requireTarget(target, opts);
    await runChange(command, fileId, target, (byInput) => ({
      kind: "add",
      editors: editors.map((v) => byInput.get(v)!.id),
      viewers: viewers.map((v) => byInput.get(v)!.id),
    }), [...editors, ...viewers]);
  });

const shareRemoveCommand = new Command("remove")
  .description("파일 공유에서 사람을 뺀다. 확인을 묻지 않는다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크 (--private 면 파일 ID 하나)")
  .argument("[fileId]", "드라이브를 지정할 때 파일 ID")
  .option("--private", "개인 드라이브")
  .option("--member <사람>", "공유에서 뺄 사람 (반복 가능)", collect)
  .addHelpText("after", [
    ...WEB_HELP,
    "",
    "예:",
    "  dooray drive share remove <project> <fileId> --member 홍길동",
  ].join("\n"))
  .action(async (first: string, second: string | undefined, opts: ShareOptions, command: Command) => {
    const { target, fileId } = driveFileArgs(first, second);
    const members = opts.member ?? [];
    if (members.length === 0) throw new DoorayCliError("--member 로 뺄 사람을 지정하세요.", EXIT_PARAM_ERROR);
    requireTarget(target, opts);
    await runChange(command, fileId, target, (byInput) => ({ kind: "remove", ids: members.map((v) => byInput.get(v)!.id) }), members);
  });

const shareListCommand = new Command("list")
  .description("파일을 누가 어떤 권한으로 공유받았는지 본다")
  .argument("<targetOrId>", "파일 ID, 또는 프로젝트 코드나 드라이브 링크 (--private 면 파일 ID 하나)")
  .argument("[fileId]", "드라이브를 지정할 때 파일 ID")
  .option("--private", "개인 드라이브")
  .addHelpText("after", [
    ...WEB_HELP,
    "--json 은 웹 응답의 {to, cc} 를 그대로 냅니다. to 가 편집, cc 가 보기입니다. --quiet 은 멤버 id 를 한 줄씩 냅니다.",
    "",
    "예:",
    "  dooray drive share list <project> <fileId>",
    "  dooray drive share list <fileId> --private",
  ].join("\n"))
  .action(async (first: string, second: string | undefined, opts: ShareOptions, command: Command) => {
    const { target, fileId } = driveFileArgs(first, second);
    requireTarget(target, opts);
    const shares = await runWebOnlyCommand(command, async (client, useProjectCache) => {
      startSpinner("공유 상태 조회 중...");
      try {
        const { shares } = await loadShares(client, fileId, target, opts, useProjectCache);
        stopSpinner(true);
        return shares;
      } catch (error) {
        stopSpinner(false);
        throw error;
      }
    }, { sessionErrorInWebMode: true });
    printDriveShares(shares, command.optsWithGlobals() as OutputOptions);
  });

export const driveShareCommand = new Command("share")
  .description("파일의 사람별 공유 추가, 해제, 조회 (웹 세션 사용)")
  .addCommand(shareAddCommand)
  .addCommand(shareRemoveCommand)
  .addCommand(shareListCommand);

