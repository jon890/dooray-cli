import { readFile, writeFile, mkdir, rename, chmod, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";

const LAST_RUN_PATH = join(homedir(), ".dooray", "last-run.json");

/**
 * 직전에 실패한 명령의 기록이다. `feedback --last` 가 읽고, 설정의 `trackLastRun` 을 켠 때만 남긴다.
 * 캐시 디렉터리 밖에 있어 `dooray cache clear` 로 지워지지 않는다.
 *
 * 모든 명령이 끝날 때 파일을 쓰면 자동화 스크립트에 뜻밖의 부수 효과가 되므로 기본은 꺼져 있고,
 * `src/index.ts` 의 최상위 catch 에서 실패한 것만 한 건 덮어쓴다. `feedback` 자신은 기록하지 않는다.
 * `cwd` 와 `env` 는 담지 않는다. 경로에 사내 프로젝트 이름이 들어갈 수 있고 이 기록은 공개 이슈에 붙는다.
 */
export interface LastRun {
  argv: string[];           // sanitized
  exitCode: number;
  errorMessage: string;
  timestamp: string;        // ISO 8601
}

function isLastRun(obj: unknown): obj is LastRun {
  if (typeof obj !== "object" || obj === null) return false;
  const o = obj as Record<string, unknown>;
  return (
    Array.isArray(o.argv) &&
    o.argv.every((a) => typeof a === "string") &&
    typeof o.exitCode === "number" &&
    typeof o.errorMessage === "string" &&
    typeof o.timestamp === "string"
  );
}

export async function readLastRun(): Promise<LastRun | null> {
  try {
    const raw = await readFile(LAST_RUN_PATH, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    return isLastRun(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeLastRun(data: LastRun): Promise<void> {
  const dir = join(homedir(), ".dooray");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700).catch(() => undefined);
  const tmp = `${LAST_RUN_PATH}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await rename(tmp, LAST_RUN_PATH);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}
