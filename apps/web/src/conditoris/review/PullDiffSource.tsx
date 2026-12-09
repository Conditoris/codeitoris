import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { FileDiffMetadata } from "@pierre/diffs";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { PullRequestDiffResult } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";

import { getRenderablePatch } from "~/lib/diffRendering";
import { useProjects } from "~/state/entities";
import { pullRequestEnvironment } from "~/state/pullRequests";

import { gitHubRepoOfRemote } from "./reviewModel";

/**
 * The diff the review page shows. The backend keeps no source, so the diff comes from GitHub
 * through this machine's own checkout of the repository, the way upstream's pull request page
 * reads it.
 */
export type DiffState =
  | { readonly kind: "no-checkout" }
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly retry: () => void }
  /** GitHub sent a patch this page can't split into files. */
  | { readonly kind: "unreadable" }
  | {
      readonly kind: "loaded";
      readonly files: ReadonlyArray<FileDiffMetadata>;
      /** GitHub sent only part of a large diff. */
      readonly partial: boolean;
    };

function repoOf(project: EnvironmentProject): ReadonlyArray<string> {
  const identity = project.repositoryIdentity;
  if (identity == null) return [];
  return [identity.locator.remoteUrl, identity.origin?.remoteUrl]
    .map(gitHubRepoOfRemote)
    .filter((repo) => repo !== null);
}

/** A project on a connected environment whose GitHub remote is `repo`, or null. */
export function useLocalCheckout(repo: string): EnvironmentProject | null {
  const projects = useProjects();
  const wanted = repo.toLowerCase();
  return (
    projects.find((project) => project.archivedAt == null && repoOf(project).includes(wanted)) ??
    null
  );
}

// The atom hands back the same answer object until the diff changes, so each is parsed once.
const parsedDiffs = new WeakMap<PullRequestDiffResult, ReadonlyArray<FileDiffMetadata> | null>();

/** The diff's files, empty for an empty patch, or null when the patch can't be parsed. */
function filesOf(
  data: PullRequestDiffResult,
  cacheScope: string,
): ReadonlyArray<FileDiffMetadata> | null {
  const cached = parsedDiffs.get(data);
  if (cached !== undefined) return cached;
  const parsed = getRenderablePatch(data.patch, cacheScope, { compactPartialHunkOffsets: true });
  const files = parsed === null ? [] : parsed.kind === "files" ? parsed.files : null;
  parsedDiffs.set(data, files);
  return files;
}

export function PullDiffSource({
  project,
  repo,
  number,
  commit,
  children,
}: {
  readonly project: EnvironmentProject;
  readonly repo: string;
  readonly number: number;
  readonly commit: string;
  readonly children: (state: DiffState) => ReactNode;
}) {
  const target = {
    environmentId: project.environmentId,
    input: { projectId: project.id, repository: repo, number, commit },
  };
  const result = useAtomValue(pullRequestEnvironment.diff(target));
  const retry = useAtomRefresh(pullRequestEnvironment.diff(target));

  if (result._tag === "Failure") return children({ kind: "failed", retry });
  const data = AsyncResult.getOrElse(result, () => null);
  if (data === null) return children({ kind: "loading" });
  const files = filesOf(data, `codeitoris-review:${repo}#${number}:${commit}`);
  if (files === null) return children({ kind: "unreadable" });
  return children({ kind: "loaded", files, partial: data.truncated || data.nextCursor !== null });
}
