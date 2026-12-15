import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/tickets` routes: the Tickets list and the get-started buttons.
 * Timestamps are ISO-8601. See plan section 7.7.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** A ticket in a list. Lists leave the description out; only the ticket's own route has it. */
export const TicketView = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  network: Schema.String,
  state: optional(Schema.String),
  /** Linear's category of `state`, such as `triage`, `backlog`, `unstarted` or `started`. */
  stateType: optional(Schema.String),
  assignee: optional(Schema.String),
  /** The branch Linear suggests for the issue. */
  branch: optional(Schema.String),
  cycle: optional(Schema.String),
  project: optional(Schema.String),
  /** Linear's priority: 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
  priority: optional(Schema.Number),
  url: optional(Schema.String),
  updatedAt: Schema.String,
});
export type TicketView = typeof TicketView.Type;

/**
 * Why the get-started list looks the way it does. `not-synced` and `unreachable` still carry the
 * tickets the backend has; the others carry none.
 */
export const StartListState = Schema.Literals([
  "ready",
  "not-connected",
  "not-linked",
  "links-unavailable",
  "not-synced",
  "unreachable",
]);
export type StartListState = typeof StartListState.Type;

export const StartListView = Schema.Struct({
  state: StartListState,
  tickets: Schema.Array(TicketView),
  note: optional(Schema.String),
  /** The last time every team was read from Linear. */
  syncedAt: optional(Schema.String),
  /** The Linear account linked on the platform, as the platform names it. */
  linkedHandle: optional(Schema.String),
  /** That account's full name in Linear, when Linear answered. */
  linkedName: optional(Schema.String),
  linkedAvatarUrl: optional(Schema.String),
});
export type StartListView = typeof StartListView.Type;

/** A repository the start button offers. `mentioned` when the ticket's text names it. */
export const RepoChoiceView = Schema.Struct({
  name: Schema.String,
  mentioned: Schema.Boolean,
});
export type RepoChoiceView = typeof RepoChoiceView.Type;

export const TicketDetailView = Schema.Struct({
  ticket: TicketView,
  description: optional(Schema.String),
  sessions: Schema.Array(Schema.String),
  pullRequests: Schema.Array(Schema.String),
  repos: Schema.Array(RepoChoiceView),
});
export type TicketDetailView = typeof TicketDetailView.Type;

/** What `POST /v1/tickets/{key}/start` answers: where the thread goes and its first prompt. */
export const TicketStartView = Schema.Struct({
  ticket: TicketView,
  /** The catalogue project the thread belongs to: the ticket's network. */
  project: Schema.String,
  branch: Schema.String,
  prompt: Schema.String,
  repos: Schema.Array(RepoChoiceView),
});
export type TicketStartView = typeof TicketStartView.Type;

/**
 * The environment server's `/api/conditoris/repos` answer, one entry per project folder or tracked
 * folder that is a GitHub checkout: which repository it holds, by its `origin` remote.
 */
export const FolderRepoView = Schema.Struct({
  folder: Schema.String,
  /** `owner/name` on GitHub. */
  name: Schema.String,
});
export type FolderRepoView = typeof FolderRepoView.Type;

/** Problem codes the start route answers with. */
export const TICKET_CLOSED = "linear.ticket-closed";
export const TICKET_NOT_FOUND = "linear.ticket-not-found";
export const LINEAR_OFF = "linear.off";
export const LINEAR_UNREACHABLE = "linear.unreachable";
