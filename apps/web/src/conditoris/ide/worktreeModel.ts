import type { ChangeKind, FileChangeView, WorktreeView } from "@conditoris/client/worktree";
import type { GitStatus } from "@pierre/trees";

const STATUS: Record<ChangeKind, GitStatus> = { M: "modified", A: "added", D: "deleted" };

/** Every uncommitted change in the worktree, by path relative to the session's folder. */
export function changesByPath(view: WorktreeView | null): ReadonlyMap<string, ChangeKind> {
  return new Map(
    (view?.repos ?? []).flatMap((repo) =>
      repo.changes.map((change) => [change.path, change.kind] as const),
    ),
  );
}

/**
 * What each repository's branch changed since its base, committed or not, plus its untracked
 * files, by path relative to the session's folder. A repository with no base shows its
 * uncommitted changes.
 */
export function branchChangesByPath(view: WorktreeView | null): ReadonlyMap<string, ChangeKind> {
  return new Map(
    (view?.repos ?? []).flatMap((repo) => {
      const since = repo.sinceBase?.changes;
      if (since === undefined) {
        return repo.changes.map((change) => [change.path, change.kind] as const);
      }
      const listed = new Set(since.map((change) => change.path));
      // Tracked edits are in the branch's diff already; an uncommitted edit that put a file back
      // as the base had it is no change at all.
      const untracked = repo.changes.filter(
        (change) => change.kind === "A" && !listed.has(change.path),
      );
      return [...since, ...untracked].map((change) => [change.path, change.kind] as const);
    }),
  );
}

/** Whether any repository's changes are counted from its branch's base, not from HEAD. */
export const countsFromBase = (view: WorktreeView | null) =>
  (view?.repos ?? []).some((repo) => repo.sinceBase != null);

/** The commit a changed file's diff starts from: its branch's base, else HEAD. */
export function diffBaseOf(view: WorktreeView | null, path: string): string {
  return repoOf(view, path)?.sinceBase?.mergeBase ?? "HEAD";
}

export function gitStatusEntries(changes: ReadonlyMap<string, ChangeKind>) {
  return [...changes].map(([path, kind]) => ({ path, status: STATUS[kind] }));
}

/** Each folder's path with a trailing slash, as the tree names folders. */
function ancestorFolders(path: string): ReadonlyArray<string> {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, index) => `${parts.slice(0, index + 1).join("/")}/`);
}

/**
 * The tree's paths: what the listing has loaded, plus every changed file so a deleted one still
 * shows. With `changedOnly`, only changed files and their folders.
 */
export function treePaths(
  listed: ReadonlyArray<{ readonly path: string; readonly kind: "file" | "directory" }>,
  changes: ReadonlyArray<FileChangeView>,
  changedOnly: boolean,
): ReadonlyArray<string> {
  const paths = new Set<string>();
  if (!changedOnly) {
    for (const entry of listed) {
      paths.add(entry.kind === "directory" ? `${entry.path}/` : entry.path);
    }
  }
  for (const change of changes) {
    for (const folder of ancestorFolders(change.path)) paths.add(folder);
    paths.add(change.path);
  }
  return [...paths].toSorted();
}

/**
 * Whether each folder is open. The tree draws a folder that holds only another folder as one row
 * with it, and a click on that row opens only the inner one, so the outer counts as open with it.
 */
export function folderFolds(
  paths: ReadonlyArray<string>,
  isOpen: (folder: string) => boolean,
): ReadonlyMap<string, boolean> {
  const children = new Map<string, string[]>();
  for (const path of paths) {
    const parent = ancestorFolders(path.replace(/\/$/, "")).at(-1);
    if (parent === undefined) continue;
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [path]);
    else siblings.push(path);
  }
  const folds = new Map<string, boolean>();
  const visit = (folder: string): boolean => {
    const known = folds.get(folder);
    if (known !== undefined) return known;
    const [only, ...others] = children.get(folder) ?? [];
    const joined = only?.endsWith("/") && others.length === 0;
    const open = isOpen(folder) || (joined === true && visit(only!));
    folds.set(folder, open);
    return open;
  };
  for (const path of paths) if (path.endsWith("/")) visit(path);
  return folds;
}

/** How many changes sit under each folder, so a collapsed repository still shows them. */
export function changeCounts(
  changes: ReadonlyMap<string, ChangeKind>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const path of changes.keys()) {
    for (const folder of ancestorFolders(path)) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return counts;
}

/** The repository a path is in, for the context header's repo and branch segments. */
export function repoOf(view: WorktreeView | null, path: string | null) {
  if (view === null) return null;
  const repos = view.repos.toSorted((a, b) => b.path.length - a.path.length);
  return (
    repos.find((repo) => path !== null && (repo.path === "" || path.startsWith(`${repo.path}/`))) ??
    (repos.length === 1 ? repos[0]! : null)
  );
}
