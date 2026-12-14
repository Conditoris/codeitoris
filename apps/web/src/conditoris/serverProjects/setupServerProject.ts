import type { ProjectView } from "@conditoris/client/memory";
import type { FolderRepoView } from "@conditoris/client/tickets";

import { type LocalProject, planSetup, serverProjectFor } from "./serverProjectsModel";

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
  /** Has the server look in the project folder again, and waits until it lists `paths`. */
  readonly rescan: (project: P, paths: ReadonlyArray<string>) => Promise<void>;
}

const shortName = (repo: string) => repo.split("/").at(-1) ?? repo;

/**
 * Makes `server` a project on this machine holding `repos`: reuses its project and folder when
 * they exist, tracks checkouts already on disk, and clones only what is missing. Resolves with the
 * project. A clone that fails leaves the others in place and fails the setup with its reason.
 */
export async function setUpServerProject<P extends LocalProject>(
  input: {
    readonly server: ProjectView;
    readonly repos: ReadonlyArray<string>;
    readonly newProjectsRoot: string;
  },
  ops: SetupOps<P>,
  onStep: (step: string) => void = () => undefined,
): Promise<P> {
  let project = serverProjectFor(input.server, ops.projects(), input.newProjectsRoot);
  if (project === null) {
    const folder = planSetup({ ...input, existing: null, folderRepos: [] }).folder;
    onStep(`Adding ${input.server.displayName}`);
    project = await ops.createProject(folder, input.server.displayName);
  }
  // Read after the project exists, so repositories already in its folder count as present.
  const plan = planSetup({ ...input, existing: project, folderRepos: await ops.folderRepos() });
  if (plan.track.length > 0) {
    onStep(`Adding ${plan.track.map((entry) => shortName(entry.repo)).join(", ")}`);
    await ops.track(
      project,
      plan.track.map((entry) => ({ path: entry.path, name: shortName(entry.repo) })),
    );
  }
  const failures: string[] = [];
  const cloned: string[] = [];
  for (const [index, entry] of plan.clone.entries()) {
    onStep(`Cloning ${shortName(entry.repo)} (${index + 1} of ${plan.clone.length})`);
    await ops.clone(entry.repo, entry.path).then(
      () => cloned.push(entry.path),
      (cause: unknown) => {
        failures.push(`${entry.repo}: ${cause instanceof Error ? cause.message : String(cause)}`);
      },
    );
  }
  const fresh = [...plan.found, ...cloned];
  if (fresh.length > 0) await ops.rescan(project, fresh);
  if (failures.length > 0) {
    throw new Error(`Couldn't clone ${failures.join("; ")}`);
  }
  return project;
}
