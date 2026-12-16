import * as Schema from "effect/Schema";

/**
 * What the IDE page's file tree reads from `GET /api/conditoris/worktree?folder=`: the
 * repositories in a session's folder, with each one's branch, its uncommitted changes and what the
 * branch changed since its base.
 */

/** `M` modified, `A` added or untracked, `D` deleted. A rename counts as `A` at its new path. */
export const ChangeKind = Schema.Literals(["M", "A", "D"]);
export type ChangeKind = typeof ChangeKind.Type;

export const FileChangeView = Schema.Struct({
  /** Relative to the session's folder, with `/` separators. */
  path: Schema.String,
  kind: ChangeKind,
});
export type FileChangeView = typeof FileChangeView.Type;

/**
 * Every file the branch changed since it left its base branch, committed or not. Untracked files
 * are only in the repository's `changes`.
 */
export const BranchChangesView = Schema.Struct({
  /** The base branch, such as `origin/main`, or null when Git could not name it. */
  baseRef: Schema.NullOr(Schema.String),
  /** The commit the branch left its base at. */
  mergeBase: Schema.String,
  changes: Schema.Array(FileChangeView),
  changesOmitted: Schema.Boolean,
});
export type BranchChangesView = typeof BranchChangesView.Type;

export const WorktreeRepoView = Schema.Struct({
  /** Relative to the session's folder. Empty when the folder is the repository. */
  path: Schema.String,
  /** `owner/name` on GitHub, or null for any other remote. */
  gitHubName: Schema.NullOr(Schema.String),
  /** Null on a detached head. */
  branch: Schema.NullOr(Schema.String),
  /** The commit HEAD points at, null in a repository with no commits. */
  head: Schema.optionalKey(Schema.NullOr(Schema.String)),
  changes: Schema.Array(FileChangeView),
  /** True when the repository had more changes than the route lists. */
  changesOmitted: Schema.Boolean,
  /** Null when the branch has no base Git can find. Older servers leave it out. */
  sinceBase: Schema.optionalKey(Schema.NullOr(BranchChangesView)),
});
export type WorktreeRepoView = typeof WorktreeRepoView.Type;

export const WorktreeView = Schema.Struct({
  folder: Schema.String,
  repos: Schema.Array(WorktreeRepoView),
});
export type WorktreeView = typeof WorktreeView.Type;
