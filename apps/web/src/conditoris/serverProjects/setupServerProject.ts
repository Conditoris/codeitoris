import type { ProjectView } from "@conditoris/client/memory";
import type { FolderRepoView } from "@conditoris/client/tickets";

import {
  type LocalProject,
  planSetup,
  serverProjectFor,
  shortRepoName,
} from "./serverProjectsModel";

/** The upstream commands setup runs, so tests can stand in for git and the project store. */
export interface SetupOps<P extends LocalProject> {
  readonly projects: () => ReadonlyArray<P>;
  /** Adds the folder as a project, creating it when missing, and resolves once the app has it. */
  readonly createProject: (folder: string, title: string) => Promise<P>;
  readonly folderRepos: () => Promise<ReadonlyArray<FolderRepoView>>;
  readonly track: (
    project: P,
    folders: ReadonlyArray<{ path: string; name: string }>,
  ) => Promise<void>;
  readonly clone: (repo: string, path: string) => Promise<void>;
  /**
   * Sets the folders the project tracks to `folders`, which has the server look in its folder
   * again, and waits until it lists `paths`.
   */
  readonly rescan: (
    project: P,
    folders: ReadonlyArray<{ path: string; name: string }>,
    paths: ReadonlyArray<string>,
  ) => Promise<void>;
}

/**
 * Makes `server` a project under `root` holding `repos`: reuses its project and folder when they
 * exist, tracks checkouts already under `root`, stops tracking folders outside it, and clones only
 * what is missing. Resolves with the project. A clone that fails leaves the others in place and
 * fails the setup with its reason.
 */
export async function setUpServerProject<P extends LocalProject>(
  input: {
    readonly server: ProjectView;
    readonly repos: ReadonlyArray<string>;
    readonly root: string;
  },
  ops: SetupOps<P>,
  onStep: (step: string) => void = () => undefined,
): Promise<P> {
  let project = serverProjectFor(input.server, ops.projects(), input.root);
  if (project === null) {
    const folder = planSetup({ ...input, existing: null, folderRepos: [] }).folder;
    onStep(`Adding ${input.server.displayName}`);
    project = await ops.createProject(folder, input.server.displayName);
  }
  // Read after the project exists, so repositories already in its folder count as present.
  const plan = planSetup({ ...input, existing: project, folderRepos: await ops.folderRepos() });
  const tracked = plan.track.map((entry) => ({
    path: entry.path,
    name: shortRepoName(entry.repo),
  }));
  if (tracked.length > 0) {
    onStep(`Adding ${tracked.map((entry) => entry.name).join(", ")}`);
    await ops.track(project, tracked);
  }
  const failures: string[] = [];
  const cloned: string[] = [];
  for (const [index, entry] of plan.clone.entries()) {
    onStep(`Cloning ${shortRepoName(entry.repo)} (${index + 1} of ${plan.clone.length})`);
    await ops.clone(entry.repo, entry.path).then(
      () => cloned.push(entry.path),
      (cause: unknown) => {
        failures.push(`${entry.repo}: ${cause instanceof Error ? cause.message : String(cause)}`);
      },
    );
  }
  const fresh = [...plan.found, ...cloned];
  if (fresh.length > 0 || plan.untrack.length > 0) {
    const untrack = new Set(plan.untrack);
    const added = (project.trackedFolders ?? [])
      .filter((folder) => folder.discovered !== true && !untrack.has(folder.path))
      .map(({ path, name }) => ({ path, name }));
    await ops.rescan(project, [...added, ...tracked], fresh);
  }
  if (failures.length > 0) {
    throw new Error(`Couldn't clone ${failures.join("; ")}`);
  }
  return project;
}
