import type { ChangeKind, FileChangeView, WorktreeView } from "@conditoris/client/worktree";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { childRepoRoots, git, gitHubRepositoryName } from "./backendSessionOpen.ts";

// A worktree with more changes than this is mid-generation or vendored; the tree marks the rest.
const MAX_CHANGES = 2000;
const MAX_REPOS = 40;

/** One `git status --porcelain=v1 -z` record's kind. */
function kindOf(code: string): ChangeKind {
  if (code === "??" || code.includes("A") || code.startsWith("R") || code.startsWith("C")) {
    return "A";
  }
  return code.includes("D") ? "D" : "M";
}

/**
 * Parses `git status --porcelain=v1 -z` output into paths relative to `within`, a folder of the
 * repository. It stops reading once it has `limit` changes, so a huge status costs no more.
 */
export function parsePorcelain(
  output: string,
  limit = Number.POSITIVE_INFINITY,
  within = "",
): { readonly changes: ReadonlyArray<FileChangeView>; readonly omitted: boolean } {
  const changes: FileChangeView[] = [];
  let start = 0;
  while (start < output.length) {
    const end = output.indexOf("\0", start);
    const record = output.slice(start, end === -1 ? output.length : end);
    start = end === -1 ? output.length : end + 1;
    if (record.length < 4) continue;
    const code = record.slice(0, 2);
    // A rename or copy is followed by its source path, which is gone from the working tree.
    if (code.startsWith("R") || code.startsWith("C")) {
      const next = output.indexOf("\0", start);
      start = next === -1 ? output.length : next + 1;
    }
    const path = record.slice(3);
    if (!path.startsWith(within)) continue;
    if (changes.length === limit) return { changes, omitted: true };
    changes.push({ path: path.slice(within.length), kind: kindOf(code) });
  }
  return { changes, omitted: false };
}

/** Whether `folder` is one of `roots` or inside one. */
export function isInsideAny(folder: string, roots: ReadonlyArray<string>, path: Path.Path) {
  const target = path.resolve(folder);
  return roots.some((root) => {
    const relative = path.relative(path.resolve(root), target);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
}

const describe = Effect.fn("Codeitoris.describeWorktreeRepo")(function* (
  folder: string,
  root: string,
) {
  const path = yield* Path.Path;
  const posix = (value: string) => value.split(path.sep).join("/");
  const outward = posix(path.relative(folder, root));
  // A folder inside the repository shows only its own part of it.
  const inward = outward.startsWith("..") ? `${posix(path.relative(root, folder))}/` : "";
  const relative = inward === "" ? outward : "";
  const prefix = relative === "" ? "" : `${relative}/`;
  const [origin, branch, head, status] = yield* Effect.all(
    [
      git(root, ["remote", "get-url", "origin"]),
      git(root, ["rev-parse", "--abbrev-ref", "HEAD"]),
      git(root, ["rev-parse", "HEAD"]),
      // Raw, since the first record can start with a space.
      git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], true),
    ],
    { concurrency: 4 },
  );
  const parsed =
    status === null ? { changes: [], omitted: false } : parsePorcelain(status, MAX_CHANGES, inward);
  return {
    path: relative,
    gitHubName: origin === null ? null : gitHubRepositoryName(origin),
    branch: branch === null || branch === "HEAD" ? null : branch,
    head,
    changes: parsed.changes.map((change) => ({ ...change, path: `${prefix}${change.path}` })),
    changesOmitted: parsed.omitted,
  };
});

/**
 * The repository the folder is in, or else each repository directly inside it, with branches
 * and uncommitted changes. A folder with no repository answers with none, and a relative path
 * with null.
 */
export const worktreeView = Effect.fn("Codeitoris.worktreeView")(function* (folder: string) {
  const path = yield* Path.Path;
  if (!path.isAbsolute(folder)) return null;
  const root = yield* git(folder, ["rev-parse", "--show-toplevel"]);
  const roots = root === null ? yield* childRepoRoots(folder) : [path.resolve(root)];
  const repos = yield* Effect.forEach(
    roots.slice(0, MAX_REPOS),
    (repoRoot) => describe(path.resolve(folder), repoRoot),
    { concurrency: 4 },
  );
  return { folder, repos } satisfies WorktreeView;
});
