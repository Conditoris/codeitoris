import * as Schema from "effect/Schema";

/**
 * Response bodies of the backend's `/v1/summaries` routes. Timestamps are ISO-8601. See plan
 * section 7.12.
 */

const optionalString = Schema.optionalKey(Schema.NullOr(Schema.String));

export const SummaryRowView = Schema.Struct({
  id: Schema.String,
  link: Schema.String,
  topic: Schema.String,
  author: Schema.String,
  mine: Schema.Boolean,
  createdAt: Schema.String,
  expiresAt: optionalString,
});
export type SummaryRowView = typeof SummaryRowView.Type;

export const NarrativeView = Schema.Struct({
  text: Schema.String,
  writtenBy: Schema.String,
  writtenAt: Schema.String,
  /** True for the author's own. */
  original: Schema.Boolean,
});
export type NarrativeView = typeof NarrativeView.Type;

export const RefView = Schema.Struct({
  /** The reference's id within the summary, for removing it. */
  id: Schema.String,
  kind: Schema.String,
  /** The item's own id: `owner/repo#12`, a ticket key, a session id. */
  target: Schema.String,
  title: optionalString,
  state: Schema.String,
  url: optionalString,
  detail: optionalString,
  /** The author's one-line note. */
  note: optionalString,
  /** The item no longer exists, and only `note` says what it was. */
  gone: Schema.optionalKey(Schema.Boolean),
});
export type RefView = typeof RefView.Type;

export const RefGroupView = Schema.Struct({
  kind: Schema.String,
  label: Schema.String,
  items: Schema.Array(RefView),
});
export type RefGroupView = typeof RefGroupView.Type;

export const RefreshView = Schema.Struct({
  available: Schema.Boolean,
  reason: optionalString,
});
export type RefreshView = typeof RefreshView.Type;

export const JoinTaskView = Schema.Struct({
  taskId: Schema.String,
  title: Schema.String,
  project: Schema.String,
});
export type JoinTaskView = typeof JoinTaskView.Type;

export const SummaryView = Schema.Struct({
  id: Schema.String,
  link: Schema.String,
  topic: Schema.String,
  author: Schema.String,
  mine: Schema.Boolean,
  createdAt: Schema.String,
  expiresAt: optionalString,
  /** The newest narrative the viewer may read; null when `narrativeWithheld` says why. */
  narrative: Schema.optionalKey(Schema.NullOr(NarrativeView)),
  /** The author's narrative, beside the viewer's own refresh, when they may read it. */
  original: Schema.optionalKey(Schema.NullOr(NarrativeView)),
  narrativeWithheld: optionalString,
  groups: Schema.Array(RefGroupView),
  /** How many items the viewer cannot see, never which. */
  hidden: Schema.Number,
  hiddenNote: optionalString,
  refresh: RefreshView,
  /** Set when "Join task" applies; otherwise the app offers "Start a session". */
  joinTask: Schema.optionalKey(Schema.NullOr(JoinTaskView)),
});
export type SummaryView = typeof SummaryView.Type;

export const StartRepoView = Schema.Struct({ name: Schema.String, branch: optionalString });
export type StartRepoView = typeof StartRepoView.Type;

export const StartPlanView = Schema.Struct({
  /** The summary's id, which the new session passes to `session_open` as `fromSummary`. */
  summary: Schema.String,
  project: Schema.String,
  repos: Schema.Array(StartRepoView),
  joinTask: Schema.optionalKey(Schema.NullOr(JoinTaskView)),
});
export type StartPlanView = typeof StartPlanView.Type;

export const SummarySeed = Schema.Struct({
  link: Schema.String,
  url: Schema.String,
  topic: Schema.String,
  narrative: optionalString,
  narrativeNote: optionalString,
  references: Schema.Array(Schema.String),
  hidden: Schema.optionalKey(Schema.Number),
  linkedSessions: Schema.optionalKey(Schema.Array(Schema.String)),
  note: Schema.String,
});
export type SummarySeed = typeof SummarySeed.Type;

/** `mine`, `shared` for the summaries the viewer opened, or `recent` for the team's. */
export type SummaryList = "mine" | "shared" | "recent";

/** Where a summary pins: a pull request as `owner/repo#12`, or a ticket by its key. */
export type PinKind = "pr" | "ticket";
