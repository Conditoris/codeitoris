import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/devservers` routes. Timestamps are ISO-8601. See plan section 7.3.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));
const list = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.Array(schema));

/** A mode conversion or reset. `kind` is `to-local`, `to-image` or `reset`. */
export const OperationView = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  by: Schema.String,
  step: Schema.String,
  done: list(Schema.String),
  startedAt: Schema.String,
  finishedAt: optional(Schema.String),
  error: optional(Schema.String),
});
export type OperationView = typeof OperationView.Type;

/** `needsExtension` is true from 30 minutes before the cap. `waiting` is oldest first. */
export const LeaseView = Schema.Struct({
  id: Schema.String,
  server: Schema.String,
  network: optional(Schema.String),
  gamemode: optional(Schema.String),
  holder: Schema.String,
  purpose: Schema.String,
  startedAt: Schema.String,
  expiresAt: Schema.String,
  capAt: Schema.String,
  extendedBy: list(Schema.String),
  needsExtension: Schema.Boolean,
  waiting: list(Schema.String),
});
export type LeaseView = typeof LeaseView.Type;

/**
 * `wanted` is a server name, or `network/gamemode` for any server of a gamemode. `id` is set on
 * your own places, to leave the queue.
 */
export const QueuedView = Schema.Struct({
  wanted: Schema.String,
  position: Schema.Number,
  ahead: list(Schema.String),
  heldBy: list(Schema.String),
  estimate: Schema.String,
  id: optional(Schema.String),
});
export type QueuedView = typeof QueuedView.Type;

export const MineView = Schema.Struct({
  leases: Schema.Array(LeaseView),
  queued: Schema.Array(QueuedView),
});
export type MineView = typeof MineView.Type;

export const DevServerView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  network: optional(Schema.String),
  gamemode: optional(Schema.String),
  mode: Schema.String,
  image: Schema.String,
  trackedImage: optional(Schema.String),
  lease: optional(LeaseView),
  /** Who waits for it, oldest first. */
  queue: list(Schema.String),
  changesSinceReset: Schema.Number,
  resetSuggested: optional(Schema.String),
  operation: optional(OperationView),
});
export type DevServerView = typeof DevServerView.Type;

/** `reason` reads after the server's name, as in "dev-7 is untagged in the panel". */
export const NotInPoolView = Schema.Struct({ name: Schema.String, reason: Schema.String });
export type NotInPoolView = typeof NotInPoolView.Type;

/** `panel` is `off`, `unreachable`, `syncing` before the first read, or `ok`. */
export const DevPoolView = Schema.Struct({
  panel: Schema.String,
  lastSyncAt: optional(Schema.String),
  error: optional(Schema.String),
  servers: Schema.Array(DevServerView),
  untagged: Schema.Number,
  notInPool: Schema.Array(NotInPoolView),
});
export type DevPoolView = typeof DevPoolView.Type;

export const ReportFile = Schema.Struct({
  path: Schema.String,
  sha256: optional(Schema.String),
  bytes: Schema.Number,
});
export type ReportFile = typeof ReportFile.Type;

export const ReportEntry = Schema.Struct({ at: Schema.String, text: Schema.String });
export type ReportEntry = typeof ReportEntry.Type;

/** A null answer was left empty, which reads as "nothing reported". */
export const FormAnswers = Schema.Struct({
  database: optional(Schema.String),
  world: optional(Schema.String),
  permissions: optional(Schema.String),
  other: optional(Schema.String),
});
export type FormAnswers = typeof FormAnswers.Type;

/**
 * What one lease left on a server. `how` is `released`, `expired`, `cap` or `reset`. `answers` is
 * null when the lease ended with no form.
 */
export const StateReport = Schema.Struct({
  id: Schema.String,
  memberName: Schema.String,
  purpose: Schema.String,
  startedAt: Schema.String,
  endedAt: Schema.String,
  how: Schema.String,
  uploads: list(ReportFile),
  deleted: list(Schema.String),
  commands: list(ReportEntry),
  conversions: list(ReportEntry),
  plugins: list(ReportFile),
  answers: optional(FormAnswers),
  lastSeenAt: optional(Schema.String),
  flags: list(Schema.String),
});
export type StateReport = typeof StateReport.Type;

export const BackupView = Schema.Struct({
  uuid: Schema.String,
  name: Schema.String,
  bytes: Schema.Number,
  successful: Schema.Boolean,
  createdAt: Schema.String,
  completedAt: optional(Schema.String),
});
export type BackupView = typeof BackupView.Type;

/** What the backend sees on a server now. `heartbeat` is the build its heartbeat reports. */
export const SnapshotView = Schema.Struct({
  mode: Schema.String,
  image: Schema.String,
  trackedImage: optional(Schema.String),
  heartbeat: optional(Schema.String),
  plugins: list(ReportFile),
  pluginsUnread: optional(Schema.String),
});
export type SnapshotView = typeof SnapshotView.Type;

/**
 * `state` is the panel's power state, `backups` is null when the panel could not be read, and
 * `note` says why.
 */
export const StatusView = Schema.Struct({
  server: DevServerView,
  state: optional(Schema.String),
  backups: optional(Schema.Array(BackupView)),
  note: optional(Schema.String),
  reports: list(StateReport),
  now: optional(SnapshotView),
  /** The panel is writing a backup over the files. Missing when the panel could not be read. */
  restoring: optional(Schema.Boolean),
});
export type StatusView = typeof StatusView.Type;

export const ReleaseView = Schema.Struct({
  report: StateReport,
  next: optional(Schema.String),
});
export type ReleaseView = typeof ReleaseView.Type;

export const MessageView = Schema.Struct({ message: Schema.String });
