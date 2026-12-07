// @effect-diagnostics nodeBuiltinImport:off - A CI gate that shells out to git, with no Effect runtime.
import * as NodeChildProcess from "node:child_process";

import { findInDiff, matchesAny, parseDenylist } from "./denylist.ts";

// The terms are themselves private, so output names where a match is and never what matched.
const terms = parseDenylist(process.env.CONDITORIS_DENYLIST ?? "");
if (terms.length === 0) {
  console.log(
    "::error::CONDITORIS_DENYLIST is empty. Add the repository secret with one private term per line.",
  );
  process.exit(1);
}

const upstreamRef = process.argv[2] ?? "upstream/main";

function git(...args: ReadonlyArray<string>): string {
  return NodeChildProcess.execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
}

const base = git("merge-base", "HEAD", upstreamRef).trim();
const locations = findInDiff(
  git(
    "-c",
    "core.quotePath=false",
    "diff",
    "--unified=0",
    "--no-renames",
    "--no-color",
    "--no-ext-diff",
    base,
    "HEAD",
  ),
  terms,
).map((finding) => finding.location);

for (const commit of git("log", "--format=%H%x00%B%x1e", `${base}..HEAD`).split("\x1e")) {
  const [sha = "", message = ""] = commit.trim().split("\0");
  if (sha !== "" && matchesAny(message, terms)) locations.push(`commit message of ${sha}`);
}

if (locations.length > 0) {
  for (const location of locations) {
    console.log(`::error::Denylisted text in ${location}. Remove it; this repository is public.`);
  }
  process.exit(1);
}
console.log(`No denylisted text in changes or commit messages since ${upstreamRef}.`);
