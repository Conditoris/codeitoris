/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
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
        description: note ?? "An admin sets the Linear credential on the backend.",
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

/** The repository to preselect: the first one the ticket names, or the only one there is. */
export function preselectedRepo(repos: ReadonlyArray<RepoChoiceView>): string | null {
  return repos.find((repo) => repo.mentioned)?.name ?? (repos.length === 1 ? repos[0]!.name : null);
}

/** Named repositories first, then the rest in the backend's order. */
export const orderedRepos = (repos: ReadonlyArray<RepoChoiceView>) => [
  ...repos.filter((repo) => repo.mentioned),
  ...repos.filter((repo) => !repo.mentioned),
];

/** The local projects that are checkouts of `repo`, an `owner/name` from the catalogue. */
export function projectsForRepo<
  P extends { readonly repositoryIdentity?: RepositoryIdentity | null | undefined },
>(projects: ReadonlyArray<P>, repo: string): ReadonlyArray<P> {
  const wanted = repo.toLowerCase();
  return projects.filter(
    (project) =>
      project.repositoryIdentity != null && repoName(project.repositoryIdentity) === wanted,
  );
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
