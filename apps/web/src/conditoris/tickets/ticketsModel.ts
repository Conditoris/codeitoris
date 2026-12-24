/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  type FolderRepoView,
  type RepoChoiceView,
  type StartListView,
  TICKET_CLOSED,
  TICKET_NOT_FOUND,
  type TicketView,
} from "@conditoris/client/tickets";
import type { RepositoryIdentity } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { repoName } from "../ask/askModel";
import { CodeitorisApiError } from "../codeitorisApi";
import { describeAge } from "../connectionPresentation";
import { messageOf } from "../useBackendData";

export interface ListNotice {
  readonly tone: "info" | "warning";
  readonly title: string;
  readonly description: string;
  readonly action: "link-linear" | "retry" | null;
}

/**
 * What the get-started list says above its tickets, or null when Linear is linked and read. The
 * backend's note explains each state; the title says it in a few words.
 */
export function startListNotice(view: StartListView, now: number): ListNotice | null {
  const note = view.note ?? null;
  switch (view.state) {
    case "ready":
      return null;
    case "not-linked":
      return {
        tone: "info",
        title: "Link Linear to see your tickets",
        description:
          note ?? "Link your Linear account on the dashboard, and your tickets show up here.",
        action: "link-linear",
      };
    case "not-connected":
      return {
        tone: "info",
        title: "Linear isn't connected yet",
        description:
          "An admin adds the Linear credential to the backend. Until then no tickets show here.",
        action: null,
      };
    case "links-unavailable":
      return {
        tone: "info",
        title: "Codeitoris can't tell who you are in Linear",
        description: note ?? "The platform does not share linked accounts with Codeitoris yet.",
        action: null,
      };
    case "not-synced":
      return {
        tone: "info",
        title: "Still reading Linear",
        description: note ?? "Tickets may be missing for a minute.",
        action: "retry",
      };
    case "unreachable": {
      const age = view.syncedAt == null ? null : describeAge(view.syncedAt, now);
      return {
        tone: "warning",
        title: "Linear isn't answering",
        description: `${note ?? "These tickets may be out of date."}${age === null ? "" : ` Last read ${age}.`}`,
        action: "retry",
      };
    }
  }
}

const PRIORITY: Record<number, string> = { 1: "Urgent", 2: "High", 3: "Medium", 4: "Low" };

export const priorityLabel = (priority: number | null | undefined) =>
  priority == null ? null : (PRIORITY[priority] ?? null);

export const isClosed = (ticket: TicketView) =>
  ticket.stateType === "completed" || ticket.stateType === "canceled";

/** How many of the tickets are in Todo, whatever the team calls that state. */
export const todoCount = (tickets: ReadonlyArray<TicketView>) =>
  tickets.filter((ticket) => ticket.stateType === "unstarted").length;

export function matchesSearch(ticket: TicketView, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text =
    `${ticket.key} ${ticket.title} ${ticket.network} ${ticket.assignee ?? ""}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

/** The branch a ticket's thread opens on: Linear's suggestion, else the key. */
export const suggestedBranch = (ticket: TicketView) => ticket.branch ?? ticket.key.toLowerCase();

/** `branch`, or the first `branch-2`, `branch-3` that no existing branch takes. */
export function freeBranchName(branch: string, taken: ReadonlySet<string>): string {
  if (!taken.has(branch)) return branch;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${branch}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The repositories to preselect: the ones the ticket names, or the only one there is. */
export function preselectedRepos(repos: ReadonlyArray<RepoChoiceView>): ReadonlyArray<string> {
  const named = repos.filter((repo) => repo.mentioned).map((repo) => repo.name);
  return named.length > 0 || repos.length !== 1 ? named : [repos[0]!.name];
}

/** Named repositories first, then the rest in the backend's order. */
export const orderedRepos = (repos: ReadonlyArray<RepoChoiceView>) => [
  ...repos.filter((repo) => repo.mentioned),
  ...repos.filter((repo) => !repo.mentioned),
];

interface LocalProject {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  readonly trackedFolders?:
    | ReadonlyArray<{ readonly path: string; readonly name: string }>
    | undefined;
}

export interface StartTarget<P> {
  readonly project: P;
  /** Tracked paths for the new worktree, or null for a project that is the repository itself. */
  readonly repositories: ReadonlyArray<string> | null;
}

/**
 * Where a session on `repos` opens: a project that is a checkout of the one repository, or a
 * project folder that tracks every picked repository, with the tracked paths its worktree takes.
 * `folderRepos` says which repository each local folder holds, read from its `origin` remote.
 */
export function startTarget<P extends LocalProject>(
  projects: ReadonlyArray<P>,
  repos: ReadonlyArray<string>,
  folderRepos: ReadonlyArray<FolderRepoView>,
): StartTarget<P> | null {
  if (repos.length === 0) return null;
  const holds = (folder: string, repo: string) =>
    folderRepos.some(
      (entry) => entry.folder === folder && entry.name.toLowerCase() === repo.toLowerCase(),
    );
  if (repos.length === 1) {
    const wanted = repos[0]!;
    const checkout = projects.find(
      (project) =>
        (project.repositoryIdentity != null &&
          repoName(project.repositoryIdentity) === wanted.toLowerCase()) ||
        holds(project.workspaceRoot, wanted),
    );
    if (checkout !== undefined) return { project: checkout, repositories: null };
  }
  for (const project of projects) {
    const folders = project.trackedFolders ?? [];
    const paths = repos.map((repo) => folders.find((folder) => holds(folder.path, repo))?.path);
    if (paths.every((path) => path !== undefined)) {
      return { project, repositories: paths as ReadonlyArray<string> };
    }
  }
  return null;
}

/**
 * The repositories ticked when the form opens: every named one if one project holds them all,
 * else the first named one this machine has, else the first it has at all.
 */
export function initialRepos<P extends LocalProject>(
  projects: ReadonlyArray<P>,
  repos: ReadonlyArray<RepoChoiceView>,
  folderRepos: ReadonlyArray<FolderRepoView>,
): ReadonlyArray<string> {
  const preferred = preselectedRepos(repos);
  if (startTarget(projects, preferred, folderRepos) !== null) return preferred;
  const onMachine = (name: string) => startTarget(projects, [name], folderRepos) !== null;
  const fallback =
    preferred.find(onMachine) ?? orderedRepos(repos).find((repo) => onMachine(repo.name))?.name;
  return fallback === undefined ? [] : [fallback];
}

/**
 * Why git would refuse `branch` as a new branch name, following `git check-ref-format --branch`,
 * or null when it is fine.
 */
export function branchNameProblem(branch: string): string | null {
  if (branch === "") return "Name the branch.";
  const invalid =
    branch === "@" ||
    branch.startsWith("-") ||
    branch.startsWith("/") ||
    branch.endsWith("/") ||
    branch.endsWith(".") ||
    branch.includes("..") ||
    branch.includes("//") ||
    branch.includes("@{") ||
    /[\x00-\x20\x7f~^:?*[\\]/.test(branch) ||
    branch.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock"));
  return invalid
    ? "Git won't accept this branch name. Leave out spaces, ~ ^ : ? * [ \\ and \"..\", and don't end it with a dot or a slash."
    : null;
}

const isApiError = Schema.is(CodeitorisApiError);

/**
 * Why starting a ticket failed, and whether the list is now out of date: a ticket closed or
 * removed in Linear since the list was read should leave it.
 */
export function startFailure(error: unknown): {
  readonly message: string;
  readonly stale: boolean;
} {
  if (!isApiError(error)) return { message: messageOf(error), stale: false };
  const stale = error.code === TICKET_CLOSED || error.code === TICKET_NOT_FOUND;
  return { message: error.detail, stale };
}
