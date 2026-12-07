// @effect-diagnostics nodeBuiltinImport:off - A CI gate that shells out to git, with no Effect runtime.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";

import {
  findStaleSeams,
  findUnlistedUpstreamChanges,
  parseNameStatus,
  parseSeamsAllowlist,
  SEAMS_FILE,
} from "./seams.ts";

const upstreamRef = process.argv[2] ?? "upstream/main";

function git(...args: ReadonlyArray<string>): string {
  return NodeChildProcess.execFileSync("git", args, { encoding: "utf8" }).trim();
}

const base = git("merge-base", "HEAD", upstreamRef);
const changes = parseNameStatus(git("diff", "--name-status", "--no-renames", base, "HEAD"));
const allowlist = parseSeamsAllowlist(NodeFS.readFileSync(SEAMS_FILE, "utf8"));

const unlisted = findUnlistedUpstreamChanges(changes, allowlist);
for (const path of findStaleSeams(changes, allowlist)) {
  console.log(
    `::warning file=${SEAMS_FILE}::${path} no longer differs from upstream; remove its entry.`,
  );
}
if (unlisted.length > 0) {
  for (const change of unlisted) {
    const verb = change.status === "D" ? "deletes" : "changes";
    console.log(
      `::error file=${change.path}::This branch ${verb} upstream file ${change.path}, which ${SEAMS_FILE} does not list. Add it there with why it is patched and what the patch is, or move the change into a file of our own.`,
    );
  }
  process.exit(1);
}
console.log(
  `${changes.length} files differ from ${upstreamRef}; every changed upstream file is in ${SEAMS_FILE}.`,
);
