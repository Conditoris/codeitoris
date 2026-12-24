import * as Effect from "effect/Effect";

import { git } from "./backendSessionOpen.ts";

// `merge x: Merge made by…` keeps the branch's own commits, so only a fast-forward counts.
const MOVED_TO =
  /^(?:reset: moving to|branch: (?:Created from|Reset to)) (\S+)$|^merge (\S+): Fast-forward$/;

const commitsSince = Effect.fn("Codeitoris.commitsSince")(function* (root: string, ref: string) {
  const count = yield* git(root, ["rev-list", "--count", `${ref}..HEAD`]);
  return count === null ? Number.POSITIVE_INFINITY : Number(count);
});

/**
 * The remote branch HEAD's branch was last put on, when that is closer than its recorded base.
 * The app records a base as it creates a branch. An agent that then runs
 * `git reset --hard origin/other` stacks its work on `other`, and against the recorded base all
 * of `other` would count as this branch's changes. Null when the recorded base holds.
 */
export const movedBaseRef = Effect.fn("Codeitoris.movedBaseRef")(function* (root: string) {
  const branch = yield* git(root, ["symbolic-ref", "--short", "-q", "HEAD"]);
  if (branch === null) return null;
  const [moves, remoteRefs, recorded] = yield* Effect.all(
    [
      git(root, ["reflog", "show", "--format=%gs", `refs/heads/${branch}`]),
      git(root, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/remotes"]),
      git(root, ["config", "--get", `branch.${branch}.t3-merge-base`]),
    ],
    { concurrency: 3 },
  );
  const remotes = new Set(remoteRefs?.split("\n"));
  const target = (moves?.split("\n") ?? [])
    .map((move) => MOVED_TO.exec(move))
    .map((match) => match?.[1] ?? match?.[2])
    .find((ref) => ref !== undefined && remotes.has(ref) && ref !== `origin/${branch}`);
  if (target === undefined) return null;
  if (recorded === null) return target;
  const [sinceTarget, sinceRecorded, sinceRemoteRecorded] = yield* Effect.all(
    [
      commitsSince(root, target),
      commitsSince(root, recorded),
      commitsSince(root, `origin/${recorded}`),
    ],
    { concurrency: 3 },
  );
  return sinceTarget < Math.min(sinceRecorded, sinceRemoteRecorded) ? target : null;
});
