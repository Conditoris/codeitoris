export interface Finding {
  readonly location: string;
}

/**
 * One term per line; blank lines and lines starting with `#` are skipped. A term matches
 * case-insensitively where a word starts, so `acme` catches `AcmeCraft` but not `placme`.
 */
export function parseDenylist(raw: string): ReadonlyArray<RegExp> {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((term) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}`, "iu"));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchesAny(text: string, terms: ReadonlyArray<RegExp>): boolean {
  return terms.some((term) => term.test(text));
}

/** Added lines of a `git diff --unified=0` as `path:line`, without the line itself. */
export function findInDiff(diff: string, terms: ReadonlyArray<RegExp>): ReadonlyArray<Finding> {
  const findings: Array<Finding> = [];
  let path: string | undefined;
  let line = 0;
  let previous = "";
  for (const text of diff.split("\n")) {
    const header = previous.startsWith("--- ") && text.startsWith("+++ ");
    previous = text;
    if (header) {
      path = text === "+++ /dev/null" ? undefined : text.slice("+++ b/".length);
      if (path !== undefined && matchesAny(path, terms)) findings.push({ location: path });
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (path === undefined || !text.startsWith("+")) continue;
    if (matchesAny(text.slice(1), terms)) findings.push({ location: `${path}:${line}` });
    line += 1;
  }
  return findings;
}
