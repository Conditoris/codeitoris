import type {
  RemoveReviewCheckoutRequest,
  ReviewCheckoutRequest,
  ReviewCheckoutView,
} from "@conditoris/client/reviewCheckout";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ProcessRunner from "../processRunner.ts";
import { unsetInheritedRepositoryEnv } from "../vcs/VcsProcess.ts";
import { gitHubRepositoryName } from "./backendSessionOpen.ts";

const QUICK = Duration.seconds(10);
// Fetching a pull request or checking out a large project can take minutes on a slow link.
const SLOW = Duration.minutes(5);
const MAX_PATCH_BYTES = 32 * 1024 * 1024;
const MAX_TREE_BYTES = 16 * 1024 * 1024;

const COMMIT = /^[0-9a-f]{40}$/;
// A branch name git accepts that can't be read as an option or a revision range.
const BRANCH = /^(?!-)(?!.*\.\.)[\w./-]+$/;

/** Why a checkout could not be made, in words the review page shows. */
export class ReviewCheckoutProblem extends Schema.TaggedError<ReviewCheckoutProblem>()(
  "ReviewCheckoutProblem",
  { status: Schema.Number, code: Schema.String, detail: Schema.String },
) {}

const refuse = (status: number, code: string, detail: string) =>
  Effect.fail(new ReviewCheckoutProblem({ status, code, detail }));

interface GitOutput {
  readonly stdout: string;
  readonly truncated: boolean;
}

/** Git's raw output, or null when git fails or runs out of time. */
const runGit = Effect.fn("Codeitoris.reviewCheckout.git")(function* (
  directory: string,
  args: ReadonlyArray<string>,
  options: { readonly timeout?: Duration.Input; readonly maxBytes?: number } = {},
) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const host = yield* HostProcess.Environment;
  const env = {
    ...unsetInheritedRepositoryEnv(host, yield* HostProcess.Platform),
    // A fetch that needs a password must fail here rather than wait on a prompt nobody sees.
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
    ...(host.GIT_SSH_COMMAND === undefined && host.GIT_SSH === undefined
      ? { GIT_SSH_COMMAND: "ssh -o BatchMode=yes" }
      : {}),
  };
  const result = yield* runner
    .run({
      command: "git",
      args: ["-C", directory, ...args],
      env,
      timeout: options.timeout ?? QUICK,
      timeoutBehavior: "timedOutResult",
      ...(options.maxBytes === undefined
        ? {}
        : { maxOutputBytes: options.maxBytes, outputMode: "truncate" as const }),
    })
    .pipe(Effect.option);
  if (Option.isNone(result) || result.value.timedOut || result.value.code !== 0) return null;
  return { stdout: result.value.stdout, truncated: result.value.stdoutTruncated } as GitOutput;
});

const gitLine = (directory: string, args: ReadonlyArray<string>) =>
  runGit(directory, args).pipe(Effect.map((output) => output?.stdout.trim() || null));

/** FNV-1a, enough to keep two repositories with the same folder name apart. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Where the review checkout of pull request `number` lives: `<worktrees>/<repository>/review-<n>-<id>`,
 * two levels down like every worktree this server makes, so the IDE and storage cleanup treat it
 * as one of theirs.
 */
export function reviewWorktreePath(
  worktreesRoot: string,
  repoRoot: string,
  commonDir: string,
  number: number,
  path: Path.Path,
): string {
  return path.join(
    worktreesRoot,
    path.basename(repoRoot),
    `review-${number}-${shortHash(path.resolve(commonDir))}`,
  );
}

/** Paths from `git diff --numstat -z` whose counts are `-`, which git prints for binary files. */
export function binaryPathsOf(numstat: string): ReadonlyArray<string> {
  const fields = numstat.split("\0");
  const binary: string[] = [];
  let index = 0;
  while (index < fields.length) {
    const record = fields[index++]!;
    if (record === "") continue;
    const [added, deleted, path = ""] = record.split("\t");
    // A rename leaves the path empty and puts the old and new paths in the next two fields.
    const newPath = path === "" ? fields[(index += 2) - 1]! : path;
    if (added === "-" && deleted === "-") binary.push(newPath);
  }
  return binary;
}

const headRef = (number: number) => `refs/codeitoris/review/${number}/head`;
const baseRef = (number: number) => `refs/codeitoris/review/${number}/base`;

/**
 * The remote whose configured URL names `repo` on GitHub, preferring `origin`. The URL is read
 * as configured, before any `insteadOf` rewrite, since that is what names the repository.
 */
export function remoteFor(remoteUrls: string, repo: string): string | null {
  const wanted = repo.toLowerCase();
  const matching = remoteUrls
    .split(/\r?\n/)
    .map((line) => /^remote\.(.+)\.url (.+)$/.exec(line))
    .filter((match) => match !== null)
    .filter((match) => gitHubRepositoryName(match[2]!)?.toLowerCase() === wanted)
    .map((match) => match[1]!);
  return matching.includes("origin") ? "origin" : (matching[0] ?? null);
}

const repositoryOf = Effect.fn("Codeitoris.reviewCheckout.repository")(function* (folder: string) {
  const root = yield* gitLine(folder, ["rev-parse", "--show-toplevel"]);
  const commonDir = yield* gitLine(folder, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  if (root === null || commonDir === null) {
    return yield* refuse(
      400,
      "codeitoris.not-a-repository",
      "The project is not a git repository.",
    );
  }
  return { root, commonDir };
});

/** Moves an existing review worktree to `commit`, or makes it. */
const placeWorktree = Effect.fn("Codeitoris.reviewCheckout.place")(function* (
  root: string,
  commonDir: string,
  worktree: string,
  commit: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (yield* fileSystem.exists(worktree).pipe(Effect.orElseSucceed(() => false))) {
    const ownCommonDir = yield* gitLine(worktree, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    if (ownCommonDir === null || path.resolve(ownCommonDir) !== path.resolve(commonDir)) {
      return yield* refuse(
        409,
        "codeitoris.review-folder-taken",
        `${worktree} exists and is not this project's review checkout. Move it away and try again.`,
      );
    }
    const moved = yield* runGit(worktree, ["checkout", "--detach", "--quiet", commit], {
      timeout: SLOW,
    });
    if (moved === null) {
      return yield* refuse(
        409,
        "codeitoris.review-checkout-changed",
        `The review checkout in ${worktree} has changes of its own, so it can't move to the new commit.`,
      );
    }
    return;
  }
  yield* runGit(root, ["worktree", "prune"]);
  const added = yield* runGit(root, ["worktree", "add", "--detach", "--quiet", worktree, commit], {
    timeout: SLOW,
  });
  if (added === null) {
    return yield* refuse(500, "codeitoris.worktree-failed", "Git couldn't make the worktree.");
  }
});

/**
 * Fetches the pull request and its base, checks out `commit` in the project's review worktree,
 * and reads the diff GitHub shows: every file changed since the branch left its base.
 */
export const prepareReviewCheckout = Effect.fn("Codeitoris.prepareReviewCheckout")(function* (
  request: ReviewCheckoutRequest,
  worktreesRoot: string,
) {
  const path = yield* Path.Path;
  const { number, commit } = request;
  if (!COMMIT.test(commit) || !BRANCH.test(request.baseRef) || number < 1) {
    return yield* refuse(400, "codeitoris.bad-request", "Name the pull request, commit and base.");
  }
  const { root, commonDir } = yield* repositoryOf(request.folder);
  const remote = remoteFor(
    (yield* gitLine(root, ["config", "--get-regexp", "^remote\\..*\\.url$"])) ?? "",
    request.repo,
  );
  if (remote === null) {
    return yield* refuse(
      400,
      "codeitoris.no-remote",
      `The project has no remote for ${request.repo}.`,
    );
  }
  // Private refs keep the fetched commits from being collected without moving any branch.
  const fetched = yield* runGit(
    root,
    [
      "fetch",
      "--no-tags",
      "--quiet",
      remote,
      `+refs/pull/${number}/head:${headRef(number)}`,
      `+refs/heads/${request.baseRef}:${baseRef(number)}`,
    ],
    { timeout: SLOW },
  );
  if (fetched === null) {
    return yield* refuse(
      502,
      "codeitoris.fetch-failed",
      `Git couldn't fetch pull request #${number} from ${remote}. Check the network and your Git sign-in.`,
    );
  }
  if ((yield* gitLine(root, ["cat-file", "-t", commit])) !== "commit") {
    return yield* refuse(
      404,
      "codeitoris.commit-missing",
      `Commit ${commit.slice(0, 7)} is no longer on the pull request.`,
    );
  }
  const mergeBase = yield* gitLine(root, ["merge-base", baseRef(number), commit]);
  if (mergeBase === null) {
    return yield* refuse(
      409,
      "codeitoris.no-merge-base",
      `The pull request shares no history with ${request.baseRef}.`,
    );
  }

  const worktree = reviewWorktreePath(worktreesRoot, root, commonDir, number, path);
  yield* placeWorktree(root, commonDir, worktree, commit);

  // Fixed prefixes and no external tools, whatever the person's git config says.
  const diffOptions = [
    "-c",
    "core.quotePath=false",
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--find-renames",
    "--src-prefix=a/",
    "--dst-prefix=b/",
  ];
  const [patch, numstat, tree] = yield* Effect.all(
    [
      runGit(root, [...diffOptions, mergeBase, commit], {
        timeout: SLOW,
        maxBytes: MAX_PATCH_BYTES,
      }),
      runGit(root, [...diffOptions, "--numstat", "-z", mergeBase, commit], { timeout: SLOW }),
      runGit(root, ["ls-tree", "-r", "-z", "--name-only", commit], {
        timeout: SLOW,
        maxBytes: MAX_TREE_BYTES,
      }),
    ],
    { concurrency: 3 },
  );
  if (patch === null || numstat === null || tree === null) {
    return yield* refuse(
      500,
      "codeitoris.diff-failed",
      "Git couldn't read the pull request's diff.",
    );
  }
  if (patch.truncated || tree.truncated) {
    return yield* refuse(
      413,
      "codeitoris.diff-too-large",
      "The pull request's diff is too large to read here.",
    );
  }
  return {
    path: worktree,
    commit,
    mergeBase,
    patch: patch.stdout,
    binary: binaryPathsOf(numstat.stdout),
    tree: tree.stdout.split("\0").filter((entry) => entry !== ""),
  } satisfies ReviewCheckoutView;
});

/** Removes the pull request's review worktree and the refs fetched for it. Nothing to remove is fine. */
export const removeReviewCheckout = Effect.fn("Codeitoris.removeReviewCheckout")(function* (
  request: RemoveReviewCheckoutRequest,
  worktreesRoot: string,
) {
  const path = yield* Path.Path;
  const fileSystem = yield* FileSystem.FileSystem;
  if (request.number < 1) {
    return yield* refuse(400, "codeitoris.bad-request", "Name the pull request.");
  }
  const { root, commonDir } = yield* repositoryOf(request.folder);
  const worktree = reviewWorktreePath(worktreesRoot, root, commonDir, request.number, path);
  if (yield* fileSystem.exists(worktree).pipe(Effect.orElseSucceed(() => false))) {
    const removed = yield* runGit(root, ["worktree", "remove", "--force", worktree], {
      timeout: SLOW,
    });
    if (removed === null) {
      return yield* refuse(500, "codeitoris.remove-failed", `Git couldn't remove ${worktree}.`);
    }
  }
  yield* runGit(root, ["update-ref", "-d", headRef(request.number)]);
  yield* runGit(root, ["update-ref", "-d", baseRef(request.number)]);
});

/** A file at `commit` in a review worktree, or null when the commit lacks it. */
export const reviewFileAt = Effect.fn("Codeitoris.reviewFileAt")(function* (
  worktree: string,
  commit: string,
  file: string,
) {
  if (!COMMIT.test(commit) || file === "") {
    return yield* refuse(400, "codeitoris.bad-request", "Name a commit and a file.");
  }
  const output = yield* runGit(worktree, ["show", `${commit}:${file}`], {
    maxBytes: MAX_PATCH_BYTES,
  });
  if (output === null) return null;
  if (output.truncated) {
    return yield* refuse(413, "codeitoris.file-too-large", "It's too large to show here.");
  }
  if (output.stdout.includes("\0")) {
    return yield* refuse(415, "codeitoris.binary-file", "It's a binary file.");
  }
  return output.stdout;
});

/** One lock per worktree, so two pages opening the same pull request don't race git. */
export function makeReviewCheckoutLocks() {
  const locks = new Map<string, Semaphore.Semaphore>();
  return (key: string) => {
    let lock = locks.get(key);
    if (lock === undefined) {
      lock = Semaphore.makeUnsafe(1);
      locks.set(key, lock);
    }
    return lock.withPermits(1);
  };
}
