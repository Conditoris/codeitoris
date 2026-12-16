import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { PullRequestDiffResult } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";

import { createPullRequestDiffFileContentsLoader } from "~/lib/diffFileContents";
import { getRenderablePatch, resolveFileDiffPath } from "~/lib/diffRendering";
import { useProjects } from "~/state/entities";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useAtomCommand } from "~/state/use-atom-command";

import { useBackendData } from "../useBackendData";
import type { PullDiffView } from "./githubSchemas";
import { type PullKey, reviewApi } from "./reviewApi";
import { gitHubRepoOfRemote, unifiedPatchOf } from "./reviewModel";
import { oldContentsOf } from "./reviewTreeModel";

/**
 * The diff the review page shows. It comes through this machine's checkout of the repository when
 * there is one, the way upstream's pull request page reads it, and from the backend otherwise.
 */
export type DiffState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly retry: () => void }
  /** GitHub sent a patch this page can't split into files. */
  | { readonly kind: "unreadable" }
  | {
      readonly kind: "loaded";
      readonly files: ReadonlyArray<FileDiffMetadata>;
      /** GitHub sent only part of a large diff. */
      readonly partial: boolean;
      /** `github` when no project on this machine holds the repository. */
      readonly source: "checkout" | "github";
      /** Files GitHub sent no hunks for, such as binary or very large ones. */
      readonly withoutPatch: ReadonlyArray<string>;
      /** Both sides of a changed file in full, for showing the whole file with its changes. */
      readonly loadFiles: FileDiffContentsLoader;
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

// Both sources hand back the same answer object until the diff changes, so each is parsed once.
const parsedDiffs = new WeakMap<object, ReadonlyArray<FileDiffMetadata> | null>();

/** The diff's files, empty for an empty patch, or null when the patch can't be parsed. */
function filesOf(
  answer: object,
  patch: string,
  cacheScope: string,
): ReadonlyArray<FileDiffMetadata> | null {
  const cached = parsedDiffs.get(answer);
  if (cached !== undefined) return cached;
  const parsed = getRenderablePatch(patch, cacheScope, { compactPartialHunkOffsets: true });
  const files = parsed === null ? [] : parsed.kind === "files" ? parsed.files : null;
  parsedDiffs.set(answer, files);
  return files;
}

const cacheScopeOf = (repo: string, number: number, commit: string) =>
  `codeitoris-review:${repo}#${number}:${commit}`;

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
  const getDiffFileContents = useAtomCommand(pullRequestEnvironment.diffFileContents);
  const loadFiles = createPullRequestDiffFileContentsLoader(getDiffFileContents, {
    environmentId: project.environmentId,
    reference: { projectId: project.id, repository: repo, number },
    commit,
    cacheKey: cacheScopeOf(repo, number, commit),
  });

  if (result._tag === "Failure") return children({ kind: "failed", retry });
  const data: PullRequestDiffResult | null = AsyncResult.getOrElse(result, () => null);
  if (data === null) return children({ kind: "loading" });
  const files = filesOf(data, data.patch, cacheScopeOf(repo, number, commit));
  if (files === null) return children({ kind: "unreadable" });
  return children({
    kind: "loaded",
    files,
    partial: data.truncated || data.nextCursor !== null,
    source: "checkout",
    withoutPatch: [],
    loadFiles,
  });
}

const loadGitHubDiff = (key: string): Promise<PullDiffView> => {
  const [pull = "", commit = ""] = key.split("@");
  const [owner = "", name = "", number = ""] = pull.split("/");
  return reviewApi.diff({ owner, name, number: Number(number) }, commit);
};

/** The diff from GitHub through the backend, for a repository with no checkout here. */
export function GitHubDiffSource({
  pullKey,
  commit,
  children,
}: {
  readonly pullKey: PullKey;
  readonly commit: string;
  readonly children: (state: DiffState) => ReactNode;
}) {
  const { owner, name, number } = pullKey;
  const { state, reload } = useBackendData(`${owner}/${name}/${number}@${commit}`, loadGitHubDiff);

  if (state.kind === "failed") return children({ kind: "failed", retry: () => void reload() });
  // After the reviewed head moves, the hook keeps the old head's answer until the new one arrives.
  if (state.kind === "loading" || state.data.headSha !== commit) {
    return children({ kind: "loading" });
  }
  const data = state.data;
  const scope = cacheScopeOf(`${owner}/${name}`, number, commit);
  const files = filesOf(data, unifiedPatchOf(data.files), scope);
  if (files === null) return children({ kind: "unreadable" });
  return children({
    kind: "loaded",
    files,
    partial: data.partial,
    source: "github",
    withoutPatch: data.files.filter((file) => file.patch == null).map((file) => file.path),
    loadFiles: gitHubFilesLoader(pullKey, commit, scope),
  });
}

/** A file's text at `commit` from the backend. Fails for a binary file or one too large. */
export async function loadHeadText(pullKey: PullKey, commit: string, path: string) {
  const file = await reviewApi.file(pullKey, commit, path);
  if (file.content != null) return file.content;
  throw new Error(
    file.omitted === "binary" ? "It's a binary file." : "It's too large to show here.",
  );
}

/** Reads the head file from the backend and rebuilds the old side from the patch. */
function gitHubFilesLoader(
  pullKey: PullKey,
  commit: string,
  scope: string,
): FileDiffContentsLoader {
  return async (fileDiff) => {
    const path = resolveFileDiffPath(fileDiff);
    const contents = await loadHeadText(pullKey, commit, path);
    const newFile = { name: path, contents, cacheKey: `${scope}:new:${path}` };
    if (fileDiff.type === "rename-pure") return { oldFile: null, newFile };
    const oldPath = fileDiff.prevName ?? path;
    return {
      oldFile: {
        name: oldPath,
        contents: oldContentsOf(fileDiff, contents),
        cacheKey: `${scope}:old:${oldPath}`,
      },
      newFile,
    };
  };
}
