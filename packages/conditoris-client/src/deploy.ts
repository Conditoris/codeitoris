import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's deploy and pending action routes. Timestamps are ISO-8601. See plan
 * sections 7.8, 8.1, 8.10 and 9.4. Names taken from the backend's `PendingAction` record are
 * final. Every field or route marked `TODO(api)` is a guess until #50 swaps in the real routes.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const ActionKind = Schema.Literals([
  "DEPLOY",
  "PROMOTION",
  "ROLLBACK",
  "HOT_PATCH",
  "DASHBOARD",
]);
export type ActionKind = typeof ActionKind.Type;

export const ActionEnvironment = Schema.Literals(["development", "staging", "production"]);
export type ActionEnvironment = typeof ActionEnvironment.Type;

// TODO(api): the backend has an `ActionState`, but its values are not published yet. #50
export const ActionState = Schema.Literals([
  "OPEN",
  "WAITING_SECOND",
  "SCHEDULED",
  "DID_NOT_START",
  "EXECUTED",
  "EXPIRED",
  "CANCELLED",
]);
export type ActionState = typeof ActionState.Type;

/** A hard rule that raised the requirement to two confirmers, and the file that made it fire. */
export const RuleHit = Schema.Struct({
  rule: Schema.String,
  // TODO(api): confirm the name, and that rules fired by a record and not a file send null. #50
  file: optional(Schema.String),
});
export type RuleHit = typeof RuleHit.Type;

// TODO(api): field names of a confirmation are assumed. #50
export const Confirmation = Schema.Struct({
  member: Schema.String,
  at: Schema.String,
  /** The viewer gave this confirmation, so they cannot give the second. */
  mine: Schema.Boolean,
});
export type Confirmation = typeof Confirmation.Type;

// TODO(api): the backend has `Started(ref, note)` and `Failed(note)`; the tag field is assumed. #50
export const ActionOutcome = Schema.Union([
  Schema.Struct({ result: Schema.Literal("Started"), ref: Schema.String, note: Schema.String }),
  Schema.Struct({ result: Schema.Literal("Failed"), note: Schema.String }),
]);
export type ActionOutcome = typeof ActionOutcome.Type;

/** The classifier subagent's answer. Text from PR bodies flows into `reasons`, so it is hostile. */
// TODO(api): shape of the classification on an action. #50
export const Classification = Schema.Struct({
  verdict: Schema.NullOr(Schema.Literals(["small", "large"])),
  reasons: Schema.String,
});
export type Classification = typeof Classification.Type;

/** Why a production deploy may be a bad idea right now. A warning, never a block. */
// TODO(api): shape of the peak hour and player threshold warning. #50
export const LoadWarning = Schema.Struct({
  playersOnline: Schema.Number,
  playerThreshold: Schema.Number,
  /** Today's peak window in the network's catalogue, as "18:00 to 22:00". */
  peakWindow: optional(Schema.String),
  inPeakHours: Schema.Boolean,
});
export type LoadWarning = typeof LoadWarning.Type;

/** The run-time check that stopped a scheduled deploy, as plan 7.8 lists them. */
// TODO(api): check names are assumed. #50
export const ScheduleCheck = Schema.Literals([
  "no_watcher",
  "release_changed",
  "confirmer_lost_deploy",
  "newer_release_live",
  "drift_blocks",
  "smoke_result_changed",
  "players_above_threshold",
]);
export type ScheduleCheck = typeof ScheduleCheck.Type;

export const FailedCheck = Schema.Struct({ check: ScheduleCheck, detail: Schema.String });
export type FailedCheck = typeof FailedCheck.Type;

export const PendingAction = Schema.Struct({
  id: Schema.String,
  kind: ActionKind,
  /** Frozen when the agent proposed it. `parameterHash` proves nobody changed them since. */
  parameters: Schema.Record(Schema.String, Schema.Unknown),
  parameterHash: Schema.String,
  network: Schema.String,
  environment: ActionEnvironment,
  proposer: Schema.String,
  /** How many confirmers the action needs: 1 or 2. */
  required: Schema.Number,
  rules: Schema.Array(RuleHit),
  confirmations: Schema.Array(Confirmation),
  startAt: optional(Schema.String),
  ref: optional(Schema.String),
  outcome: optional(ActionOutcome),
  // TODO(api): every field below is assumed. #50
  state: ActionState,
  /** One plain line, such as "Send 2026.12.09-1 to players". */
  title: Schema.String,
  createdAt: Schema.String,
  /** 10 minutes after creation, or 30 minutes after the first of two confirmations. */
  expiresAt: Schema.String,
  classification: optional(Classification),
  loadWarning: optional(LoadWarning),
  /** The release's smoke run failed, so confirming overrides it and needs a written reason. */
  smokeFailed: Schema.optionalKey(Schema.Boolean),
  failedCheck: optional(FailedCheck),
  // TODO(api): the viewer's standing on this action, so the screen can say why they can't confirm. #50
  viewerIsProposer: Schema.Boolean,
  viewerCanDeploy: Schema.Boolean,
});
export type PendingAction = typeof PendingAction.Type;

/** What the person adds when they confirm. The backend refuses a stale `parameterHash`. */
// TODO(api): request body of the confirm route. #50
export interface ConfirmRequest {
  readonly parameterHash: string;
  /** The environment name the person typed, for production. */
  readonly typedEnvironment?: string;
  /** Set to schedule for later. */
  readonly startAt?: string;
  readonly smokeOverrideReason?: string;
  readonly rollbackReason?: string;
}

export const SmokeResult = Schema.Literals(["passed", "failed", "running", "not_run"]);
export type SmokeResult = typeof SmokeResult.Type;

export const ReleasePull = Schema.Struct({
  repo: Schema.String,
  number: Schema.Number,
  title: Schema.String,
});
export type ReleasePull = typeof ReleasePull.Type;

// TODO(api): shape of a release as the Deploy tab reads it. #50
export const Release = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  network: Schema.String,
  lane: Schema.Literals(["release", "hotfix", "content"]),
  digests: Schema.Array(Schema.Struct({ repo: Schema.String, digest: Schema.String })),
  pulls: Schema.Array(ReleasePull),
  required: Schema.Number,
  smoke: SmokeResult,
  smokeOverrideReason: optional(Schema.String),
  /** Staging holds a release built before a hotfix or content change went live. */
  behindProduction: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.String,
});
export type Release = typeof Release.Type;

/** What one environment runs, and whether the backend's picture of it is current. */
// TODO(api): shape of an environment's line. #50
export const EnvironmentState = Schema.Struct({
  environment: ActionEnvironment,
  release: optional(Schema.String),
  since: optional(Schema.String),
  serversReporting: Schema.Number,
  servers: Schema.Number,
  /** Set when a source went quiet for longer than its reconcile interval. */
  staleSince: optional(Schema.String),
});
export type EnvironmentState = typeof EnvironmentState.Type;

// TODO(api): shape of the promotion set. #50
export const PromotionSet = Schema.Struct({
  id: Schema.String,
  network: Schema.String,
  /** In dependency order. */
  repos: Schema.Array(
    Schema.Struct({ repo: Schema.String, commit: Schema.String, pulls: Schema.Number }),
  ),
  /** The pending action that confirms it, while one is open. */
  actionId: optional(Schema.String),
});
export type PromotionSet = typeof PromotionSet.Type;

// TODO(api): shape of a scheduled deploy. #50
export const ScheduledDeploy = Schema.Struct({
  actionId: Schema.String,
  release: Schema.String,
  environment: ActionEnvironment,
  startAt: Schema.String,
  state: Schema.Literals(["waiting", "waiting_for_watcher", "did_not_start", "lapsed"]),
  failedCheck: optional(FailedCheck),
});
export type ScheduledDeploy = typeof ScheduledDeploy.Type;

// TODO(api): shape of a rollback record. #50
export const Rollback = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  environment: ActionEnvironment,
  at: Schema.String,
  by: Schema.String,
  reason: Schema.String,
});
export type Rollback = typeof Rollback.Type;

export const RolloutServer = Schema.Struct({
  name: Schema.String,
  proxy: Schema.Boolean,
  /** The release its heartbeat reports, or null while it is down. */
  release: optional(Schema.String),
  step: Schema.Literals(["waiting", "draining", "restarting", "verifying", "done", "failed"]),
  detail: optional(Schema.String),
});
export type RolloutServer = typeof RolloutServer.Type;

/** A deploy job in flight, paused or failed, server by server. */
// TODO(api): shape of a deploy job's state. #50
export const RolloutState = Schema.Struct({
  jobId: Schema.String,
  release: Schema.String,
  previousRelease: optional(Schema.String),
  environment: ActionEnvironment,
  state: Schema.Literals(["running", "paused", "failed", "finished"]),
  servers: Schema.Array(RolloutServer),
});
export type RolloutState = typeof RolloutState.Type;

/** Sentry's error signal for one release on one environment. Issue titles are plain text. */
// TODO(api): shape of the Sentry signal, from the Sentry integration being built. #50
export const SentrySignal = Schema.Struct({
  release: Schema.String,
  environment: ActionEnvironment,
  newIssues: Schema.Number,
  regressions: Schema.Number,
  /** Errors jumped after the deploy. */
  spike: Schema.Boolean,
  topIssues: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      count: Schema.Number,
      url: Schema.String,
    }),
  ),
});
export type SentrySignal = typeof SentrySignal.Type;

// TODO(api): shape of an incident, from the `Incident` record in plan section 6. #50
export const Incident = Schema.Struct({
  id: Schema.String,
  network: Schema.String,
  title: Schema.String,
  startedAt: Schema.String,
  endedAt: optional(Schema.String),
  releases: Schema.Array(Schema.String),
  servers: Schema.Array(Schema.String),
  openedBy: Schema.String,
  closedBy: optional(Schema.String),
  /** The error spike that opened it, when Sentry opened it. */
  // TODO(api): how an incident links to the spike that opened it. #50
  spike: optional(SentrySignal),
});
export type Incident = typeof Incident.Type;

/** One network's deploy state, read from records and heartbeats, never from the agent. */
// TODO(api): route and shape of the Deploy tab's state panel. #50
export const DeployOverview = Schema.Struct({
  network: Schema.String,
  displayName: Schema.String,
  checkedAt: Schema.String,
  playersOnline: Schema.Number,
  playerThreshold: Schema.Number,
  inPeakHours: Schema.Boolean,
  environments: Schema.Array(EnvironmentState),
  releases: Schema.Array(Release),
  promotion: optional(PromotionSet),
  scheduled: Schema.Array(ScheduledDeploy),
  rollbacks: Schema.Array(Rollback),
  rollouts: Schema.Array(RolloutState),
  incidents: Schema.Array(Incident),
  // TODO(api): where the Sentry signals arrive, per release and environment. #50
  sentry: Schema.Array(SentrySignal),
  /** Sentry's base URL from the backend's config. Issue links outside it never open. */
  // TODO(api): where the Sentry base URL comes from. #50
  sentryBaseUrl: optional(Schema.String),
});
export type DeployOverview = typeof DeployOverview.Type;

/** The players' changelog for a release, in the network's Discord format. */
// TODO(api): shape of the changelog draft and its edited text. #50
export const ChangelogDraft = Schema.Struct({
  releaseId: Schema.String,
  releaseName: Schema.String,
  network: Schema.String,
  /** The deployer's edited text when there is one, else the agent's draft. */
  text: Schema.String,
  editedBy: optional(Schema.String),
  editedAt: optional(Schema.String),
  /** PRs players can't see, which the draft left out. */
  leftOut: Schema.Array(ReleasePull),
});
export type ChangelogDraft = typeof ChangelogDraft.Type;
