import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";

import { vcsEnvironment } from "~/state/vcs";

// The most refs one listing returns; a query narrows it to names containing the branch.
const LIMIT = 200;

const NONE = Atom.make<
  ReadonlyArray<AsyncResult.AsyncResult<{ refs: ReadonlyArray<{ name: string }> }, unknown>>
>([]).pipe(Atom.withLabel("codeitoris:taken-branches:none"));

const takenBranchesAtom = Atom.family((key: string) => {
  const [environmentId, cwds, branch] = JSON.parse(key) as [EnvironmentId, string[], string];
  const listings = cwds.map((cwd) =>
    vcsEnvironment.listRefs({
      environmentId,
      input: { cwd, query: branch, refKind: "local", limit: LIMIT },
    }),
  );
  return Atom.make((get) => listings.map((listing) => get(listing))).pipe(
    Atom.withLabel(`codeitoris:taken-branches:${key}`),
  );
});

/**
 * Local branch names containing `branch` in any of the checkouts at `cwds`. A worktree on several
 * repositories needs the name free in each one. Compare with `has`, which is exact.
 */
export function useTakenBranches(
  environmentId: EnvironmentId | null,
  cwds: ReadonlyArray<string>,
  branch: string,
): ReadonlySet<string> {
  const key =
    environmentId === null || cwds.length === 0 || branch === ""
      ? null
      : JSON.stringify([environmentId, cwds, branch]);
  const results = useAtomValue(key === null ? NONE : takenBranchesAtom(key));
  return new Set(
    results.flatMap((result) =>
      (AsyncResult.getOrElse(result, () => null)?.refs ?? []).map((ref) => ref.name),
    ),
  );
}
