import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { parseArgs, loadPersonaConfig } from "./lib/config.mjs";
import {
  classifyInvolvement,
  getMe,
  getPost,
  listComments,
  listPosts,
} from "./lib/dooray.mjs";

function sanitizeForTerminal(value) {
  return String(value).replace(/[\u0000-\u001f\u007f]/g, "?");
}

function hasRefreshFlag(flags) {
  for (const flag of flags) {
    if (flag !== "--refresh") {
      throw new Error(`알 수 없는 옵션입니다: ${flag}`);
    }
  }
  return flags.includes("--refresh");
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

async function writePrivateFile(path, contents) {
  const temporaryPath = join(
    dirname(path),
    `.${basename(path)}.${process.pid}.tmp`,
  );

  try {
    await writeFile(temporaryPath, contents, { mode: 0o600 });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

/*
 * corpus.jsonl 은 한 줄이 표본 하나(업무 본문이나 댓글)다.
 * id 는 본문이면 "{postId}#body", 댓글이면 "{postId}#log-{logId}" 다.
 * involvement 는 내가 작성자·담당자·참조자 중 무엇인지다.
 * assigneeKind 는 담당자가 사람(member)인지 그룹(group)인지 없는지(none)이며 수신자 축 판정의 근거다.
 * 그룹으로 접수된 업무는 대외 문의인 경우가 많다.
 */
function involvementFields(involvement) {
  return {
    involvement: {
      authored: involvement.authored,
      assigned: involvement.assigned,
      cc: involvement.cc,
    },
    assigneeKind: involvement.assigneeKind,
  };
}

function bodyEntry(target, post, detail, involvement) {
  return {
    id: `${post.id}#body`,
    kind: "body",
    projectId: target.projectId,
    projectCode: target.code,
    postId: post.id,
    postNumber: post.number,
    subject: post.subject,
    createdAt: detail.createdAt,
    mimeType: detail.body.mimeType,
    text: detail.body.content,
    ...involvementFields(involvement),
  };
}

function commentEntry(target, post, comment, involvement) {
  return {
    id: `${post.id}#log-${comment.id}`,
    kind: "comment",
    projectId: target.projectId,
    projectCode: target.code,
    postId: post.id,
    postNumber: post.number,
    subject: post.subject,
    createdAt: comment.createdAt,
    mimeType: comment.body.mimeType,
    text: comment.body.content,
    ...involvementFields(involvement),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const refresh = hasRefreshFlag(args.flags);
  const { config } = await loadPersonaConfig(args.configPath);

  if (config.targets.length === 0) {
    process.stderr.write(
      "수집 대상이 없습니다. discover-targets.mjs를 먼저 실행해 대상을 선택하세요.\n",
    );
    process.exitCode = 1;
    return;
  }

  const outDir = args.outDir ?? config.workDir;
  const corpusPath = join(outDir, "corpus.jsonl");
  if (!refresh && (await fileExists(corpusPath))) {
    process.stderr.write(
      "기존 corpus.jsonl을 유지합니다. 다시 수집하려면 --refresh를 사용하세요.\n",
    );
    return;
  }

  const me = await getMe();
  const entries = [];

  try {
    await collectEntries(config, me, entries);
  } catch (error) {
    // 호출 한도나 네트워크 오류로 중간에 멈추면 이미 모은 원문이 사라진다.
    // 완성본(corpus.jsonl)과 섞이지 않게 따로 저장하고, 다시 실행할 때 참고하게 한다.
    if (entries.length > 0) {
      const partialPath = join(outDir, "corpus.partial.jsonl");
      await mkdir(outDir, { recursive: true, mode: 0o700 });
      await writePrivateFile(partialPath, serializeEntries(entries));
      process.stderr.write(
        `중간에 멈췄지만 모은 ${entries.length}건은 ${partialPath} 에 저장했습니다. corpus.jsonl 은 만들지 않았습니다.\n`,
      );
    }
    throw error;
  }

  await mkdir(outDir, { recursive: true, mode: 0o700 });
  await writePrivateFile(corpusPath, serializeEntries(entries));
  // 완성본을 만들었으면 이전 실패가 남긴 부분 저장본은 쓸모가 없다.
  await rm(join(outDir, "corpus.partial.jsonl"), { force: true });
  process.stdout.write(
    `${JSON.stringify({ outputPath: corpusPath, entries: entries.length })}\n`,
  );
}

function serializeEntries(entries) {
  return (
    entries.map((entry) => JSON.stringify(entry)).join("\n") +
    (entries.length > 0 ? "\n" : "")
  );
}

async function collectEntries(config, me, entries) {
  for (let targetIndex = 0; targetIndex < config.targets.length; targetIndex += 1) {
    const target = config.targets[targetIndex];
    process.stderr.write(
      `프로젝트 수집 중: ${targetIndex + 1}/${config.targets.length}\n`,
    );
    const posts = await listPosts(target.projectId, {
      since: config.since,
    });
    const candidates = posts
      .map((post) => ({
        post,
        involvement: classifyInvolvement(post, me.organizationMemberId),
      }))
      .filter(
        ({ involvement }) =>
          involvement.authored || involvement.assigned || involvement.cc,
      );

    for (let index = 0; index < candidates.length; index += 1) {
      const { post, involvement } = candidates[index];
      if (involvement.authored) {
        const detail = await getPost(post.id);
        // 첨부만 있거나 권한으로 본문이 누락된 업무가 섞여 있다.
        // 여기서 예외를 올리면 앞서 모은 표본까지 저장 전에 사라진다.
        if (detail?.body == null) {
          process.stderr.write(`본문 없음, 건너뜀: ${post.id}\n`);
        } else {
          entries.push(bodyEntry(target, post, detail, involvement));
        }
      }

      const comments = await listComments(post.id);
      for (const comment of comments) {
        if (
          comment?.creator?.member?.organizationMemberId !==
          me.organizationMemberId
        ) {
          continue;
        }
        if (comment?.body == null) {
          process.stderr.write(`댓글 본문 없음, 건너뜀: ${comment.id}\n`);
          continue;
        }
        entries.push(commentEntry(target, post, comment, involvement));
      }

      if ((index + 1) % 25 === 0 || index + 1 === candidates.length) {
        process.stderr.write(
          `관련 업무 처리 중: ${index + 1}/${candidates.length}\n`,
        );
      }
    }
  }
}

main().catch((error) => {
  process.stderr.write(
    `수집 실패: ${sanitizeForTerminal(error?.message ?? error)}\n`,
  );
  process.exitCode = 1;
});
