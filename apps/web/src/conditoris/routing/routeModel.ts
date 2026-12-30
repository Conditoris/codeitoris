/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ProjectView } from "@conditoris/client/memory";
import type { RouteProjectView, RouteTaskView, RouteView } from "@conditoris/client/route";
import type { FolderRepoView } from "@conditoris/client/tickets";

import {
  type LocalProject,
  repoFolders,
  serverProjectFor,
  shortRepoName,
} from "../serverProjects/serverProjectsModel";
import { serverDisplayName } from "../serverProjects/serverName";

/** A server project as the start screen names it. */
export interface RouteTarget {
  /** `global` or a network slug. */
  readonly slug: string;
  readonly displayName: string;
}

/** Where a prompt's work goes: a project, the repositories it needs, and the task it joins. */
export interface Destination {
  readonly project: RouteTarget;
  readonly repos: ReadonlyArray<string>;
  /** The task the new thread's session joins, or null for a task of its own. */
  readonly taskId: string | null;
  /** Set when the work touches no repository's files, so it needs no clone or worktree. */
  readonly withoutCode?: true;
}

/** What the start screen does with the backend's answer. */
export type RouteStep =
  | { readonly kind: "go"; readonly to: Destination }
  /** A teammate's task matches: joining is the default, starting a task of one's own the other. */
  | {
      readonly kind: "offer-join";
      readonly task: RouteTaskView;
      readonly join: Destination;
      readonly own: Destination;
    }
  /** Two projects are about as likely: the person picks. */
  | { readonly kind: "choose"; readonly candidates: ReadonlyArray<Destination> }
  /** The person may not work there; `message` says what they lack. */
  | { readonly kind: "refuse"; readonly message: string }
  /** The answer names nowhere to go, so the person picks the project the way the app always has. */
  | { readonly kind: "ask" };

const targetOf = (project: RouteProjectView): RouteTarget => ({
  slug: project.slug,
  displayName: serverDisplayName(project.slug, project.name),
});

/** The repositories the backend matched that `slug` owns, each once. */
const reposOwnedBy = (view: RouteView, slug: string) => [
  ...new Set(view.repos.filter((repo) => repo.owner === slug).map((repo) => repo.repo)),
];

/**
 * Every repository the backend matched, each once, the routed project's first. Work that spans the
 * global project and a network gets worktrees in both.
 */
const allRepos = (view: RouteView, slug: string) => [
  ...new Set([...reposOwnedBy(view, slug), ...view.repos.map((repo) => repo.repo)]),
];

/**
 * The step for the backend's answer. An answer missing what its action needs falls back to the
 * next safest reading, never to a guess: a task action without its task starts a task of its own
 * in the routed project, and a choice of one becomes that one.
 */
export function routeStep(view: RouteView): RouteStep {
  const project = targetOf(view.project);
  const fresh: Destination = { project, repos: allRepos(view, project.slug), taskId: null };
  const task = view.tasks.find((candidate) => candidate.id === view.taskId) ?? null;
  // A task's own project may differ from the routed one; its name comes from the choices if listed.
  const taskDestination = (found: RouteTaskView): Destination => {
    const named = [view.project, ...view.choices].find((entry) => entry.slug === found.project);
    return {
      project:
        named === undefined
          ? {
              slug: found.project,
              displayName: serverDisplayName(found.project, found.project),
            }
          : targetOf(named),
      repos: found.repos,
      taskId: found.id,
    };
  };
  switch (view.action) {
    case "join-own":
      return task === null ? { kind: "go", to: fresh } : { kind: "go", to: taskDestination(task) };
    case "join-teammate":
      if (task === null || !task.canJoin) return { kind: "go", to: fresh };
      return { kind: "offer-join", task, join: taskDestination(task), own: fresh };
    case "new-task":
      return {
        kind: "go",
        to: view.needsCode === false ? { ...fresh, repos: [], withoutCode: true } : fresh,
      };
    case "choose-project": {
      // More than two means nothing in the prompt matched, so no two of them are likelier.
      if (view.choices.length > 2) return { kind: "ask" };
      const candidates = view.choices.map((choice) => ({
        project: targetOf(choice),
        repos: reposOwnedBy(view, choice.slug),
        taskId: null,
      }));
      if (candidates.length === 2) return { kind: "choose", candidates };
      return candidates[0] === undefined ? { kind: "ask" } : { kind: "go", to: candidates[0] };
    }
    case "no-access":
      return {
        kind: "refuse",
        message: view.note ?? `Your account can't start work in ${project.displayName}.`,
      };
  }
}

/** A thread on this machine whose session is on a task. */
export interface TaskThread<P> {
  readonly taskId: string;
  readonly project: P;
  readonly worktreePath: string;
}

/** How the draft is sent once the destination is known on this machine. */
export type Placement<P> =
  | {
      readonly kind: "ready";
      readonly project: P;
      /** An existing worktree to work in, or null for new worktrees. */
      readonly worktreePath: string | null;
      /** Tracked paths that get a new worktree, or null for the server's default. */
      readonly repositories: ReadonlyArray<string> | null;
      readonly taskId: string | null;
    }
  /** The server project, or some of its repositories, are not on this machine yet. */
  | {
      readonly kind: "needs-setup";
      readonly server: ProjectView;
      readonly repos: ReadonlyArray<string>;
    }
  /** The catalogue the member can see has no such project. */
  | { readonly kind: "unknown"; readonly name: string };

/**
 * `repos` as the catalogue names them. Agents write a task's repositories themselves and get owners
 * wrong, so a name with another owner becomes the one catalogue repository called that. One that is
 * neither in the catalogue nor in `held` is left out, since there is nothing to clone.
 */
function knownRepos(
  repos: ReadonlyArray<string>,
  servers: ReadonlyArray<ProjectView>,
  held: ReadonlyMap<string, string>,
): ReadonlyArray<string> {
  const catalogue = new Map(
    servers.flatMap((server) => server.repos.map(({ name }) => [name.toLowerCase(), name])),
  );
  const known = new Map<string, string>();
  for (const repo of repos) {
    const key = repo.toLowerCase();
    if (catalogue.has(key) || held.has(key)) {
      known.set(key, repo);
      continue;
    }
    const short = shortRepoName(key);
    const namesakes = [...catalogue].filter(([name]) => shortRepoName(name) === short);
    const [only] = namesakes;
    if (only !== undefined && namesakes.length === 1 && !known.has(only[0])) known.set(...only);
  }
  return [...known.values()];
}

/**
 * Where on this machine `to` goes. A task the person already has a worktree for here reuses it;
 * anything else gets new worktrees in its server project, for the repositories it names.
 */
export function placeOnMachine<P extends LocalProject>(
  to: Destination,
  local: {
    readonly servers: ReadonlyArray<ProjectView>;
    readonly projects: ReadonlyArray<P>;
    readonly folderRepos: ReadonlyArray<FolderRepoView>;
    readonly taskThreads: ReadonlyArray<TaskThread<P>>;
    readonly serverProjectsRoot: string | null;
  },
): Placement<P> {
  const existing =
    to.taskId === null
      ? undefined
      : local.taskThreads.find((thread) => thread.taskId === to.taskId);
  if (existing !== undefined) {
    return {
      kind: "ready",
      project: existing.project,
      worktreePath: existing.worktreePath,
      repositories: null,
      taskId: to.taskId,
    };
  }
  const server = local.servers.find((candidate) => candidate.slug === to.project.slug);
  if (server === undefined) return { kind: "unknown", name: to.project.displayName };
  const root = local.serverProjectsRoot;
  const project = serverProjectFor(server, local.projects, root);
  if (project === null || root === null) {
    return { kind: "needs-setup", server, repos: knownRepos(to.repos, local.servers, new Map()) };
  }
  const folders = repoFolders(project, local.folderRepos, root);
  const repos = knownRepos(to.repos, local.servers, folders);
  const paths = repos.map((repo) => folders.get(repo.toLowerCase()));
  if (paths.some((path) => path === undefined)) {
    return { kind: "needs-setup", server, repos };
  }
  return {
    kind: "ready",
    project,
    worktreePath: null,
    repositories: paths.length === 0 ? null : (paths as ReadonlyArray<string>),
    taskId: to.taskId,
  };
}
