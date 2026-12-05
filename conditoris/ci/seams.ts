export const SEAMS_FILE = "conditoris/SEAMS.md";

export interface FileChange {
  readonly status: string;
  readonly path: string;
}

/** The paths in the first column of SEAMS.md's tables, written as `code`. */
export function parseSeamsAllowlist(markdown: string): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (match?.[1]) paths.add(match[1]);
  }
  return paths;
}

/** `git diff --name-status --no-renames` output, one change per line. */
export function parseNameStatus(output: string): ReadonlyArray<FileChange> {
  return output
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const [status = "", path = ""] = line.split("\t");
      return { status: status.charAt(0), path };
    });
}

/** Upstream files the fork changed or deleted that SEAMS.md does not list. New files are free. */
export function findUnlistedUpstreamChanges(
  changes: ReadonlyArray<FileChange>,
  allowlist: ReadonlySet<string>,
): ReadonlyArray<FileChange> {
  return changes.filter((change) => change.status !== "A" && !allowlist.has(change.path));
}

/** Files SEAMS.md lists that no longer differ from upstream, so the entry can go. */
export function findStaleSeams(
  changes: ReadonlyArray<FileChange>,
  allowlist: ReadonlySet<string>,
): ReadonlyArray<string> {
  const changed = new Set(changes.map((change) => change.path));
  return [...allowlist].filter((path) => !changed.has(path)).toSorted();
}
