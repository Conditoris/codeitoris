import type { ProjectView } from "@conditoris/client/memory";
import type { FolderRepoView } from "@conditoris/client/tickets";
import type { RepositoryIdentity } from "@t3tools/contracts";

/**
 * A server project is the global project or one network's, as the backend's catalogue lists them.
 * On this machine it is one folder that holds its repositories: upstream's multi-repo project,
 * titled with the server's name. Every such folder sits under one root the server names, and
 * nothing outside it is reused, so the person's own checkouts stay theirs.
 */

export interface LocalProject {
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  readonly trackedFolders?:
    | ReadonlyArray<{
        readonly path: string;
        readonly name: string;
        /** Found inside the project folder by the server rather than added. */
        readonly discovered?: boolean | undefined;
      }>
    | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly isScratch?: true;
}

const lower = (name: string) => name.toLowerCase();
const isLive = (project: LocalProject) => project.archivedAt == null && project.isScratch !== true;
/** A project folder of repositories, not a checkout of one. */
const isFolderProject = (project: LocalProject) => project.repositoryIdentity == null;

const trimSlash = (path: string) => path.replace(/[\\/]+$/, "");
const sameFolder = (a: string, b: string) => lower(trimSlash(a)) === lower(trimSlash(b));
/** Whether `folder` is strictly below `root`. */
const isInside = (folder: string, root: string) => {
  const base = lower(trimSlash(root));
  const candidate = lower(folder);
  return candidate.startsWith(`${base}/`) || candidate.startsWith(`${base}\\`);
};

/** `name` of an `owner/name` repository. */
export const shortRepoName = (repo: string) => repo.split("/").at(-1) ?? repo;

/** `root` joined with `name`, with the separator `root` already uses. */
function joinFolder(root: string, name: string): string {
  const base = trimSlash(root);
  return `${base}${base.includes("\\") ? "\\" : "/"}${name}`;
}

/** The folder a server project gets when this machine sets it up. */
export const serverFolder = (root: string, server: ProjectView) =>
  joinFolder(root, server.displayName);

/**
 * The local project under `root` that is `server`: a folder project with the server's name, or
 * the one in the folder setup would use. Renaming it in the app breaks the name match; setup then
 * finds it again by its folder.
 */
export function serverProjectFor<P extends LocalProject>(
  server: ProjectView,
  projects: ReadonlyArray<P>,
  root: string | null,
): P | null {
  if (root === null) return null;
  const live = projects.filter(
    (project) =>
      isLive(project) && isFolderProject(project) && isInside(project.workspaceRoot, root),
  );
  return (
    live.find((project) => lower(project.title) === lower(server.displayName)) ??
    live.find((project) => sameFolder(project.workspaceRoot, serverFolder(root, server))) ??
    null
  );
}

/**
 * Where `project` holds each repository under `root`, by lower-case `owner/name`. A folder it
 * tracks outside `root` is the person's own and never counts.
 */
export function repoFolders(
  project: LocalProject,
  folderRepos: ReadonlyArray<FolderRepoView>,
  root: string,
): ReadonlyMap<string, string> {
  const folders = [
    project.workspaceRoot,
    ...(project.trackedFolders ?? []).map((f) => f.path),
  ].filter((folder) => isInside(folder, root));
  const found = new Map<string, string>();
  for (const folder of folders) {
    const entry = folderRepos.find((candidate) => sameFolder(candidate.folder, folder));
    if (entry !== undefined && !found.has(lower(entry.name))) found.set(lower(entry.name), folder);
  }
  return found;
}

export interface SetupPlan {
  /** The folder the project lives in. */
  readonly folder: string;
  /** Repositories the project already holds. */
  readonly present: ReadonlyArray<string>;
  /** Checkouts elsewhere under the root the project tracks instead of cloning again. */
  readonly track: ReadonlyArray<{ readonly repo: string; readonly path: string }>;
  /** Checkouts already in the folder that the server has not listed yet; a rescan picks them up. */
  readonly found: ReadonlyArray<string>;
  /** Folders the project tracks outside the root, which setup stops tracking. */
  readonly untrack: ReadonlyArray<string>;
  /** Repositories to clone into the folder, with where each goes. */
  readonly clone: ReadonlyArray<{ readonly repo: string; readonly path: string }>;
}

/**
 * What setting up `server` with `repos` takes: repositories already in the project stay, a
 * checkout elsewhere under `root` is tracked where it is, and the rest are cloned. Checkouts
 * outside `root` are the person's own and never used.
 */
export function planSetup(input: {
  readonly server: ProjectView;
  readonly repos: ReadonlyArray<string>;
  readonly existing: LocalProject | null;
  readonly folderRepos: ReadonlyArray<FolderRepoView>;
  readonly root: string;
}): SetupPlan {
  const folder = input.existing?.workspaceRoot ?? serverFolder(input.root, input.server);
  const held =
    input.existing === null
      ? new Map()
      : repoFolders(input.existing, input.folderRepos, input.root);
  const untrack = (input.existing?.trackedFolders ?? [])
    .map((tracked) => tracked.path)
    .filter((path) => !isInside(path, input.root));
  const present: string[] = [];
  const track: Array<{ repo: string; path: string }> = [];
  const clone: Array<{ repo: string; path: string }> = [];
  const found: string[] = [];
  const shortNames = new Set<string>();
  const seen = new Set<string>();
  for (const repo of input.repos) {
    if (seen.has(lower(repo))) continue;
    seen.add(lower(repo));
    if (held.has(lower(repo))) {
      present.push(repo);
      continue;
    }
    const checkouts = input.folderRepos.filter((entry) => lower(entry.name) === lower(repo));
    const inside = checkouts.find((entry) => isInside(entry.folder, folder));
    if (inside !== undefined) {
      found.push(inside.folder);
      continue;
    }
    const elsewhere = checkouts.find((entry) => isInside(entry.folder, input.root));
    if (elsewhere !== undefined) {
      track.push({ repo, path: elsewhere.folder });
      continue;
    }
    const [owner = "", name = repo] = repo.split("/");
    // Two owners can each have a repository of the same name, here or already on disk.
    const isTaken =
      shortNames.has(lower(name)) ||
      input.folderRepos.some((entry) => sameFolder(entry.folder, joinFolder(folder, name)));
    const short = isTaken ? `${owner}-${name}` : name;
    shortNames.add(lower(short));
    clone.push({ repo, path: joinFolder(folder, short) });
  }
  return { folder, present, track, found, clone, untrack };
}
