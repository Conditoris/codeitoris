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

const CLONES_AT_ONCE = 3;

async function cloneAll(
  entries: ReadonlyArray<{ readonly repo: string; readonly path: string }>,
  clone: SetupOps<LocalProject>["clone"],
  onStep: (step: string) => void,
) {
  const results = new Map<string, string | null>();
  const active = new Set<string>();
  const waiting = [...entries];
  const report = () => {
    if (active.size === 0) return;
    onStep(`Cloning ${[...active].join(", ")} (${results.size} of ${entries.length} done)`);
  };
  const worker = async () => {
    for (let entry = waiting.shift(); entry !== undefined; entry = waiting.shift()) {
      const { repo, path } = entry;
      active.add(shortRepoName(repo));
      report();
      const failure = await clone(repo, path).then(
        () => null,
        (cause: unknown) =>
          `${repo} into ${path}: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
      active.delete(shortRepoName(repo));
      results.set(path, failure);
      report();
    }
  };
  await Promise.all(Array.from({ length: CLONES_AT_ONCE }, worker));
  return {
    cloned: entries.map((entry) => entry.path).filter((path) => results.get(path) === null),
    failures: entries.flatMap((entry) => results.get(entry.path) ?? []),
  };
}

interface SetupInput {
  readonly server: ProjectView;
  readonly repos: ReadonlyArray<string>;
  readonly root: string;
}

const lastSetup = new Map<string, Promise<unknown>>();

/**
 * Makes `server` a project under `root` holding `repos`, reusing what is there and cloning only what
 * is missing. A clone that fails leaves the others in place and fails the setup with its reason.
 * Setups of one server run one after another, so a second one finds the first one's clones.
 */
export function setUpServerProject<P extends LocalProject>(
  input: SetupInput,
  ops: SetupOps<P>,
  onStep: (step: string) => void = () => undefined,
): Promise<P> {
  const key = `${input.root}\0${input.server.slug}`;
  const run = () => runSetup(input, ops, onStep);
  const setup = (lastSetup.get(key) ?? Promise.resolve()).then(run, run);
  lastSetup.set(key, setup);
  return setup;
}

async function runSetup<P extends LocalProject>(
  input: SetupInput,
  ops: SetupOps<P>,
  onStep: (step: string) => void,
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
  const { cloned, failures } = await cloneAll(plan.clone, ops.clone, onStep);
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
