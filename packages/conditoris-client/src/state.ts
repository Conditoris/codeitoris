import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/state/{project}` routes, as the State page reads them. `{project}` is
 * a network slug or `global`. Timestamps are ISO-8601. See plan section 7.14.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const ServerView = Schema.Struct({
  name: Schema.String,
  environment: Schema.String,
  group: Schema.String,
  image: Schema.String,
  imageRepo: optional(Schema.String),
  tag: Schema.String,
  digest: Schema.String,
  commit: Schema.String,
  commitMessage: Schema.String,
  builtAt: optional(Schema.String),
  status: Schema.String,
  players: Schema.Number,
  heardAt: Schema.String,
  /** No heartbeat for 30 seconds. */
  silent: Schema.Boolean,
  pinned: optional(Schema.String),
});
export type ServerView = typeof ServerView.Type;

/** A gamemode or image on one environment. `commit` is null while its servers disagree. */
export const LiveGroupView = Schema.Struct({
  name: Schema.String,
  environment: Schema.String,
  commit: optional(Schema.String),
  commitMessage: optional(Schema.String),
  digest: optional(Schema.String),
  since: optional(Schema.String),
  reporting: Schema.Number,
  known: Schema.Number,
  mixed: Schema.Boolean,
  servers: Schema.Array(ServerView),
});
export type LiveGroupView = typeof LiveGroupView.Type;

/** `ref` is the id to follow: a learning id, or an image digest for `version.live`. */
export const StateEventView = Schema.Struct({
  id: Schema.String,
  network: Schema.String,
  kind: Schema.String,
  at: Schema.String,
  text: Schema.String,
  why: optional(Schema.String),
  repos: Schema.Array(Schema.String),
  servers: Schema.Array(Schema.String),
  ref: optional(Schema.String),
});
export type StateEventView = typeof StateEventView.Type;

export const MergedPull = Schema.Struct({
  repo: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  branch: Schema.String,
  mergedAt: Schema.String,
});
export type MergedPull = typeof MergedPull.Type;

export const UpcomingTicket = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  state: Schema.String,
  assignee: optional(Schema.String),
  cycle: optional(Schema.String),
  repos: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type UpcomingTicket = typeof UpcomingTicket.Type;

/** The brief as a session with every repository reads it, fitted to `budget` tokens. */
export const BriefPreview = Schema.Struct({
  text: Schema.String,
  tokens: Schema.Number,
  budget: Schema.Number,
  builtAt: Schema.String,
});
export type BriefPreview = typeof BriefPreview.Type;

/**
 * One network's whole state, or shared code's. `listening` is false while the backend reads no
 * heartbeats, so live versions are unknown. `merged` and `upcoming` stay empty until their sources
 * are connected, which the two `Connected` flags say.
 */
export const StateView = Schema.Struct({
  project: Schema.String,
  displayName: Schema.String,
  builtAt: Schema.String,
  eventsTo: optional(Schema.String),
  listening: Schema.Boolean,
  lastHeardAt: optional(Schema.String),
  gamemodesRunning: Schema.Number,
  gamemodes: Schema.Number,
  serversReporting: Schema.Number,
  servers: Schema.Number,
  production: Schema.Array(LiveGroupView),
  staging: Schema.Array(LiveGroupView),
  problems: Schema.Array(Schema.String),
  /** Who holds which dev server, one line each. Only for members who develop on the network. */
  heldDevServers: Schema.optionalKey(Schema.Array(Schema.String)),
  recent: Schema.Array(StateEventView),
  pullRequestsConnected: Schema.Boolean,
  merged: Schema.Array(MergedPull),
  waitingInDev: Schema.Array(MergedPull),
  ticketsConnected: Schema.Boolean,
  upcoming: Schema.Array(UpcomingTicket),
  brief: BriefPreview,
});
export type StateView = typeof StateView.Type;
