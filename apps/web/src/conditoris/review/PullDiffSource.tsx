/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type { ReviewCheckoutRequest, ReviewCheckoutView } from "@conditoris/client/reviewCheckout";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { ReactNode } from "react";

import { getRenderablePatch, resolveFileDiffPath } from "~/lib/diffRendering";
import { useProjects } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";

import { type BackendData, useBackendData } from "../useBackendData";
import type { PullDiffView, PullTreeView } from "./githubSchemas";
import { checkoutApi, type PullKey, reviewApi } from "./reviewApi";
import { gitHubRepoOfRemote, unifiedPatchOf } from "./reviewModel";
import { oldContentsOf } from "./reviewTreeModel";

/** Where the diff came from. A checkout's diff is complete; GitHub's stops at 3,000 files. */
export type DiffSource =
  | { readonly kind: "checkout"; readonly path: string }
  | {
      readonly kind: "github";
      /** Why the checkout failed, null when none was tried. */
      readonly checkoutProblem: string | null;
      readonly retryCheckout: (() => void) | null;
    };

export type TreeState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "loaded"; readonly files: ReadonlyArray<string>; readonly truncated: boolean };

/**
 * The diff the review page shows. With a project for the repository on this machine it comes from
 * a checkout of the pull request in its own worktree, and from GitHub through the backend otherwise.
 */
export type DiffState =
  | { readonly kind: "loading"; readonly message: string }
  | { readonly kind: "failed"; readonly retry: () => void }
  /** GitHub sent a patch this page can't split into files. */
  | { readonly kind: "unreadable" }
  | {
      readonly kind: "loaded";
      readonly files: ReadonlyArray<FileDiffMetadata>;
      /** GitHub stopped listing files at its cap. */
      readonly partial: boolean;
      readonly source: DiffSource;
      /** Files with no hunks, such as binary or very large ones. */
      readonly withoutPatch: ReadonlyArray<string>;
      /** Both sides of a changed file in full, for showing the whole file with its changes. */
      readonly loadFiles: FileDiffContentsLoader;
      /** Every file at the head, for the tree. */
      readonly tree: TreeState;
      /** A file at the head. Fails for a binary file or one too large. */
      readonly readFile: (path: string) => Promise<string>;
    };

function repoOf(project: EnvironmentProject): ReadonlyArray<string> {
  const identity = project.repositoryIdentity;
  if (identity == null) return [];
  return [identity.locator.remoteUrl, identity.origin?.remoteUrl]
    .map(gitHubRepoOfRemote)
    .filter((repo) => repo !== null);
}

/**
 * A project whose GitHub remote is `repo`, or null. Only the primary environment's, since the
 * checkout route runs on that server.
 */
export function useLocalCheckout(repo: string): EnvironmentProject | null {
  const projects = useProjects();
  const primary = usePrimaryEnvironmentId();
  const wanted = repo.toLowerCase();
  return (
    projects.find(
      (project) =>
        project.environmentId === primary &&
        project.archivedAt == null &&
        repoOf(project).includes(wanted),
    ) ?? null
  );
}

// Each source hands back the same answer object until the diff changes, so each is parsed once.
const parsedDiffs = new WeakMap<object, ReadonlyArray<FileDiffMetadata> | null>();

/**
 * The diff's files except `skipped` ones, empty for an empty patch, or null when the patch can't
 * be parsed.
 */
function filesOf(
  answer: object,
  patch: string,
  cacheScope: string,
  skipped: ReadonlySet<string> = new Set(),
): ReadonlyArray<FileDiffMetadata> | null {
  const cached = parsedDiffs.get(answer);
  if (cached !== undefined) return cached;
  const parsed = getRenderablePatch(patch, cacheScope, { compactPartialHunkOffsets: true });
  const files =
    parsed === null
      ? []
      : parsed.kind === "files"
        ? parsed.files.filter((file) => !skipped.has(resolveFileDiffPath(file)))
        : null;
  parsedDiffs.set(answer, files);
  return files;
}

const cacheScopeOf = (repo: string, number: number, commit: string) =>
  `codeitoris-review:${repo}#${number}:${commit}`;

/**
 * Reads both sides of a changed file whole. Without `readOld` the old side is rebuilt from the
 * new one and the patch.
 */
function filesLoader(
  scope: string,
  readNew: (path: string) => Promise<string>,
  readOld: ((path: string) => Promise<string>) | null,
): FileDiffContentsLoader {
  return async (fileDiff) => {
    const path = resolveFileDiffPath(fileDiff);
    const contents = await readNew(path);
    const newFile = { name: path, contents, cacheKey: `${scope}:new:${path}` };
    if (fileDiff.type === "rename-pure") return { oldFile: null, newFile };
    const oldPath = fileDiff.prevName ?? path;
    return {
      oldFile: {
        name: oldPath,
        contents: readOld === null ? oldContentsOf(fileDiff, contents) : await readOld(oldPath),
        cacheKey: `${scope}:old:${oldPath}`,
      },
      newFile,
    };
  };
}

const pullAt = (key: string) => {
  const [pull = "", commit = ""] = key.split("@");
  const [owner = "", name = "", number = ""] = pull.split("/");
  return { pullKey: { owner, name, number: Number(number) }, commit };
};
const loadGitHubDiff = (key: string): Promise<PullDiffView> => {
  const { pullKey, commit } = pullAt(key);
  return reviewApi.diff(pullKey, commit);
};
const loadGitHubTree = (key: string): Promise<PullTreeView> => {
  const { pullKey, commit } = pullAt(key);
  return reviewApi.tree(pullKey, commit);
};

function treeOf(state: BackendData<PullTreeView>, commit: string): TreeState {
  if (state.kind === "failed") return { kind: "failed", message: state.message };
  if (state.kind === "loading" || state.data.headSha !== commit) return { kind: "loading" };
  return {
    kind: "loaded",
    files: state.data.files.map((file) => file.path),
    truncated: state.data.truncated,
  };
}

/** A file's text at `commit` from the backend. Fails for a binary file or one too large. */
async function loadHeadText(pullKey: PullKey, commit: string, path: string) {
  const file = await reviewApi.file(pullKey, commit, path);
  if (file.content != null) return file.content;
  throw new Error(
    file.omitted === "binary" ? "It's a binary file." : "It's too large to show here.",
  );
}

/** The diff from GitHub through the backend. */
export function GitHubDiffSource({
  pullKey,
  commit,
  checkoutProblem = null,
  retryCheckout = null,
  children,
}: {
  readonly pullKey: PullKey;
  readonly commit: string;
  readonly checkoutProblem?: string | null;
  readonly retryCheckout?: (() => void) | null;
  readonly children: (state: DiffState) => ReactNode;
}) {
  const { owner, name, number } = pullKey;
  const key = `${owner}/${name}/${number}@${commit}`;
  const { state, reload } = useBackendData(key, loadGitHubDiff);
  const { state: treeState } = useBackendData(key, loadGitHubTree);

  if (state.kind === "failed") return children({ kind: "failed", retry: () => void reload() });
  // After the reviewed head moves, the hook keeps the old head's answer until the new one arrives.
  if (state.kind === "loading" || state.data.headSha !== commit) {
    return children({ kind: "loading", message: "Loading the diff from GitHub…" });
  }
  const data = state.data;
  const scope = cacheScopeOf(`${owner}/${name}`, number, commit);
  const files = filesOf(data, unifiedPatchOf(data.files), scope);
  if (files === null) return children({ kind: "unreadable" });
  const readFile = (path: string) => loadHeadText(pullKey, commit, path);
  return children({
    kind: "loaded",
    files,
    partial: data.partial,
    source: { kind: "github", checkoutProblem, retryCheckout },
    withoutPatch: data.files.filter((file) => file.patch == null).map((file) => file.path),
    loadFiles: filesLoader(scope, readFile, null),
    tree: treeOf(treeState, commit),
    readFile,
  });
}

const loadCheckout = (key: string): Promise<ReviewCheckoutView> =>
  checkoutApi.prepare(JSON.parse(key) as ReviewCheckoutRequest);

/**
 * The diff from a checkout of the pull request in its own worktree on this machine, which holds
 * every changed file. Falls back to GitHub's diff, saying why, when the checkout fails.
 */
export function CheckoutDiffSource({
  project,
  pullKey,
  repo,
  baseRef,
  commit,
  children,
}: {
  readonly project: EnvironmentProject;
  readonly pullKey: PullKey;
  readonly repo: string;
  readonly baseRef: string;
  readonly commit: string;
  readonly children: (state: DiffState) => ReactNode;
}) {
  const request: ReviewCheckoutRequest = {
    folder: project.workspaceRoot,
    repo,
    number: pullKey.number,
    commit,
    baseRef,
  };
  const { state, reload } = useBackendData(JSON.stringify(request), loadCheckout);

  if (state.kind === "failed") {
    return (
      <GitHubDiffSource
        pullKey={pullKey}
        commit={commit}
        checkoutProblem={state.message}
        retryCheckout={() => void reload()}
      >
        {children}
      </GitHubDiffSource>
    );
  }
  if (state.kind === "loading" || state.data.commit !== commit) {
    return children({
      kind: "loading",
      message: `Checking out #${pullKey.number} in its own worktree…`,
    });
  }
  const checkout = state.data;
  const scope = cacheScopeOf(repo, pullKey.number, commit);
  // Git writes a binary file as one line with no hunks; the page lists it apart.
  const files = filesOf(checkout, checkout.patch, scope, new Set(checkout.binary));
  if (files === null) return children({ kind: "unreadable" });
  const readAt = (at: string) => (path: string) => checkoutApi.file(checkout.path, at, path);
  const readFile = readAt(commit);
  return children({
    kind: "loaded",
    files,
    partial: false,
    source: { kind: "checkout", path: checkout.path },
    withoutPatch: checkout.binary,
    loadFiles: filesLoader(scope, readFile, readAt(checkout.mergeBase)),
    tree: { kind: "loaded", files: checkout.tree, truncated: false },
    readFile,
  });
}
