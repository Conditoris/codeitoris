import * as Schema from "effect/Schema";

/**
 * The backend's pending action and release routes under `/v1`, as the Deploy tab, the confirm
 * screen and the inbox read them. Timestamps are ISO-8601, and the backend leaves null fields out.
 * Each schema carries the fields the app reads; decoding ignores the rest. See plan sections 7.8,
 * 8.1, 8.10 and 9.4.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const ActionKind = Schema.Literals([
  "deploy",
  "promotion",
  "rollback",
  "hot-patch",
  "dashboard",
]);
export type ActionKind = typeof ActionKind.Type;

export const ActionEnvironment = Schema.Literals(["development", "staging", "production"]);
export type ActionEnvironment = typeof ActionEnvironment.Type;

/**
 * Only `pending` takes confirmations. `scheduled` waits for its start time, then `watching` waits
 * for a deployer to say they are watching. `stopped` means a check failed at run time, and
 * `lapsed` that nobody said they were watching in time.
 */
export const ActionState = Schema.Literals([
  "pending",
  "scheduled",
  "watching",
  "ready",
  "executed",
  "failed",
  "rejected",
  "expired",
  "stopped",
  "lapsed",
]);
export type ActionState = typeof ActionState.Type;

export const ActionProposer = Schema.Struct({
  memberId: Schema.String,
  memberName: Schema.String,
  /** The agent session that proposed it, absent when the member proposed it themselves. */
  session: optional(Schema.String),
});
export type ActionProposer = typeof ActionProposer.Type;

/** One reason the action needs the confirmers it does, written by the backend. */
export const RuleHit = Schema.Struct({
  rule: Schema.String,
  confirmers: Schema.Number,
  detail: Schema.String,
  /** The file or record that fired it. It comes from a pull request, so it is plain text. */
  path: optional(Schema.String),
});
export type RuleHit = typeof RuleHit.Type;

export const Confirmation = Schema.Struct({
  memberId: Schema.String,
  memberName: Schema.String,
  at: Schema.String,
});
export type Confirmation = typeof Confirmation.Type;

export const PendingActionView = Schema.Struct({
  id: Schema.String,
  kind: ActionKind,
  network: Schema.String,
  environment: ActionEnvironment,
  state: ActionState,
  /** One plain line the backend wrote, such as "Deploy 2026.12.09-1 to production". */
  summary: Schema.String,
  proposer: ActionProposer,
  /** Frozen when it was proposed. `parameterHash` proves nobody changed them since. */
  parameters: Schema.Record(Schema.String, Schema.Unknown),
  parameterHash: Schema.String,
  /** How many members must confirm: 1 or 2. */
  required: Schema.Number,
  waitingFor: Schema.Number,
  rules: Schema.Array(RuleHit),
  confirmations: Schema.Array(Confirmation),
  youConfirmed: Schema.Boolean,
  /**
   * Names of the members who can still confirm it and were seen with `deploy` on its network in the
   * last hour. Empty once it no longer takes confirmations.
   */
  asked: Schema.Array(Schema.String),
  /** Whether the viewer holds `deploy` on this action's network now. */
  viewerCanDeploy: Schema.Boolean,
  /** Peak hour and player threshold warnings from when it was proposed. Never a block. */
  warnings: Schema.Array(Schema.String),
  createdAt: Schema.String,
  expiresAt: Schema.String,
  startAt: optional(Schema.String),
  watcher: optional(Confirmation),
  /** What the executor or a failed check said, for a person to read. */
  outcome: optional(Schema.String),
  /** What the executor started, such as a rollout id. */
  ref: optional(Schema.String),
});
export type PendingActionView = typeof PendingActionView.Type;

/** The backend refuses a stale `parameterHash`, and a production action without `typedEnvironment`. */
export interface ConfirmRequest {
  readonly parameterHash: string;
  readonly typedEnvironment?: string;
  /** Raises the action to two confirmers. Nothing lowers it again. */
  readonly askForSecond?: boolean;
}

/** Takes one production slot back to the release it ran before. */
export interface RollbackRequest {
  readonly network: string;
  /** A `SlotView.slot`, such as `gamemode:survival` or `proxies`. */
  readonly slot: string;
  /** 10 to 500 characters, kept with the rollback. */
  readonly reason: string;
}

/** What one slot runs: staging as `all`, production per `gamemode:<slug>` and `proxies`. */
export const SlotView = Schema.Struct({
  environment: Schema.String,
  slot: Schema.String,
  release: Schema.String,
  name: Schema.String,
  since: Schema.String,
  /** The release before, which a rollback goes back to. */
  previous: optional(Schema.String),
});
export type SlotView = typeof SlotView.Type;

/** One server of a rollout and the release its heartbeat reports. */
export const ServerView = Schema.Struct({
  name: Schema.String,
  repo: Schema.String,
  release: Schema.String,
  updated: Schema.Boolean,
});
export type ServerView = typeof ServerView.Type;

export const RolloutView = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(["deploy", "rollback", "hot-patch"]),
  release: Schema.String,
  name: Schema.String,
  environment: Schema.String,
  scope: Schema.String,
  state: Schema.Literals(["running", "completed", "failed", "refused"]),
  /** The member's display name. */
  requestedBy: Schema.String,
  createdAt: Schema.String,
  servers: Schema.Array(ServerView),
  /** The safe next step, written by the backend. */
  next: Schema.String,
  previous: optional(Schema.String),
  /** A rollback's typed reason. */
  reason: optional(Schema.String),
  attention: optional(Schema.String),
});
export type RolloutView = typeof RolloutView.Type;

export const Incident = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  started: Schema.String,
  openedByName: Schema.String,
  releases: Schema.Array(Schema.String),
  servers: Schema.Array(Schema.String),
  ended: optional(Schema.String),
  closedByName: optional(Schema.String),
});
export type Incident = typeof Incident.Type;

/** A network's releases per environment, read from records and heartbeats, never from the agent. */
export const RolloutStateView = Schema.Struct({
  network: Schema.String,
  live: Schema.Array(SlotView),
  /** Plain lines comparing staging with production. */
  notes: Schema.Array(Schema.String),
  /** Running rollouts and the latest failed or refused ones. */
  rollouts: Schema.Array(RolloutView),
  rollbacks: Schema.Array(RolloutView),
  /** Deploys confirmed for later, one line each. */
  scheduled: Schema.Array(Schema.String),
  incidents: Schema.Array(Incident),
});
export type RolloutStateView = typeof RolloutStateView.Type;

export const Verdict = Schema.Literals(["small", "large"]);
export type Verdict = typeof Verdict.Type;

/**
 * The classifier's reading of a release. Its reasons come from PR bodies, which anyone with a PR can
 * write, so they are plain text.
 */
export const ClassificationView = Schema.Struct({
  verdict: Verdict,
  confirmersRequired: Schema.Number,
  agentVerdict: optional(Verdict),
  agentReasons: Schema.Array(Schema.String),
  agentProblem: optional(Schema.String),
});
export type ClassificationView = typeof ClassificationView.Type;

/** A pull request the draft leaves out because players would not notice it. */
export const LeftOutPull = Schema.Struct({
  /** `owner/name#number`. */
  pull: Schema.String,
  title: Schema.String,
  reason: Schema.String,
});
export type LeftOutPull = typeof LeftOutPull.Type;

/** The players' changelog for a release, in the network's Discord format. */
export const ChangelogView = Schema.Struct({
  /** The release's id, absent until promotion registers the release. */
  id: optional(Schema.String),
  name: Schema.String,
  /** What copying gives: the deployer's edit when there is one, else the draft. */
  copyText: Schema.String,
  draft: Schema.String,
  edited: optional(Schema.String),
  /** The editor's display name. */
  editedBy: optional(Schema.String),
  editedAt: optional(Schema.String),
  leftOut: Schema.Array(LeftOutPull),
});
export type ChangelogView = typeof ChangelogView.Type;

/** What the backend knows about a release's contents. Each part is absent until it exists. */
export const ReleaseContentView = Schema.Struct({
  network: Schema.String,
  /** The release's id, absent until promotion registers the release. */
  id: optional(Schema.String),
  name: Schema.String,
  classification: optional(ClassificationView),
  /** A classifier run a deployer asked for. It sets confirmers only once a deployer accepts it. */
  pendingClassification: optional(ClassificationView),
  changelog: optional(ChangelogView),
});
export type ReleaseContentView = typeof ReleaseContentView.Type;

/** When a production deploy is warned as peak time. `from` and `to` are `HH:mm` in `zone`. */
export const PeakHours = Schema.Struct({
  zone: Schema.String,
  from: Schema.String,
  to: Schema.String,
});
export type PeakHours = typeof PeakHours.Type;

/** How many of a network's servers in one environment report heartbeats. */
export const EnvironmentHealthView = Schema.Struct({
  environment: Schema.String,
  serversReporting: Schema.Number,
  serversSilent: Schema.Number,
  /** When the longest-quiet server was last heard. Absent while every server reports. */
  staleSince: optional(Schema.String),
});
export type EnvironmentHealthView = typeof EnvironmentHealthView.Type;

/** One network the member can deploy: players, the limits a production deploy is warned against. */
export const NetworkOverviewView = Schema.Struct({
  network: Schema.String,
  displayName: Schema.String,
  /** Players on production now. Absent when the heartbeats cannot say. */
  playersOnline: optional(Schema.Number),
  playerThreshold: optional(Schema.Number),
  peakHours: optional(PeakHours),
  environments: Schema.Array(EnvironmentHealthView),
});
export type NetworkOverviewView = typeof NetworkOverviewView.Type;

export const SmokeRun = Schema.Struct({
  state: Schema.Literals(["pending", "passed", "failed"]),
  since: Schema.String,
  summary: optional(Schema.String),
  reportedByName: optional(Schema.String),
});
export type SmokeRun = typeof SmokeRun.Type;

export const ReleaseRecord = Schema.Struct({
  id: Schema.String,
  network: Schema.String,
  name: Schema.String,
  hotfix: Schema.Boolean,
  registeredAt: Schema.String,
  smoke: optional(SmokeRun),
  /** Why error tracking gave no reading of the release, written by the backend. */
  signal: optional(Schema.String),
  productionAt: optional(Schema.String),
});
export type ReleaseRecord = typeof ReleaseRecord.Type;

/** What a production deploy of the release needs now. */
export const ConfirmerRequirement = Schema.Struct({
  confirmers: Schema.Number,
  rules: Schema.Array(RuleHit),
  /** Why production refuses the release, such as a failed smoke run. */
  blocked: optional(Schema.String),
});
export type ConfirmerRequirement = typeof ConfirmerRequirement.Type;

export const ReleaseView = Schema.Struct({
  release: ReleaseRecord,
  production: ConfirmerRequirement,
});
export type ReleaseView = typeof ReleaseView.Type;

export const PromotedPull = Schema.Struct({
  repo: Schema.String,
  number: Schema.Number,
  /** From the pull request, so plain text. */
  title: Schema.String,
});
export type PromotedPull = typeof PromotedPull.Type;

export const PromotionStepView = Schema.Struct({
  repo: Schema.String,
  ahead: Schema.Number,
  phase: Schema.String,
});
export type PromotionStepView = typeof PromotionStepView.Type;

/** The promotion set that made a release: the repos it moved and the pull requests it carried. */
export const PromotionSetView = Schema.Struct({
  id: Schema.String,
  state: Schema.String,
  steps: Schema.Array(PromotionStepView),
  pulls: Schema.Array(PromotedPull),
  /** Pull requests past the first 100, not listed. */
  morePulls: Schema.Number,
  blockers: Schema.Array(Schema.String),
  /** The pending action that confirms the promotion. */
  actionId: optional(Schema.String),
  failure: optional(
    Schema.Struct({ repo: Schema.String, reason: Schema.String, next: Schema.String }),
  ),
});
export type PromotionSetView = typeof PromotionSetView.Type;

export const SignalVerdict = Schema.Literals([
  "clear",
  "noisy",
  "spike",
  "not-configured",
  "unknown",
]);
export type SignalVerdict = typeof SignalVerdict.Type;

/**
 * What Sentry says about a release on one environment since it got there, from the reads the
 * backend stored. Its lines quote Sentry, which quotes crash text, so they are plain text.
 */
export const ReleaseSignalView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  environment: Schema.String,
  since: Schema.String,
  verdict: SignalVerdict,
  newIssues: Schema.Number,
  regressions: Schema.Number,
  spikes: Schema.Number,
  readAt: optional(Schema.String),
  reason: optional(Schema.String),
  lines: Schema.Array(Schema.String),
  /** The incident an error spike on the release opened. */
  incident: optional(Schema.String),
  /** The Sentry server's origin, absent when the network names no Sentry projects. */
  sentryUrl: optional(Schema.String),
});
export type ReleaseSignalView = typeof ReleaseSignalView.Type;

/**
 * One call to the backend's `/v1`, through whatever carries the member's session. `decode` turns
 * the answer into the result.
 */
export type BackendCall = <A>(
  method: "GET" | "POST" | "PUT",
  path: string,
  decode: (json: unknown) => A,
  options?: { readonly body?: unknown; readonly query?: Record<string, string> },
) => Promise<A>;

const decodeAction = Schema.decodeUnknownSync(PendingActionView);
const decodeActions = Schema.decodeUnknownSync(Schema.Array(PendingActionView));
const decodeState = Schema.decodeUnknownSync(RolloutStateView);
const decodeContent = Schema.decodeUnknownSync(ReleaseContentView);
const decodeChangelog = Schema.decodeUnknownSync(ChangelogView);
const decodeOverview = Schema.decodeUnknownSync(Schema.Array(NetworkOverviewView));
const decodeReleases = Schema.decodeUnknownSync(Schema.Array(ReleaseView));
const decodePromotion = Schema.decodeUnknownSync(PromotionSetView);
const decodeSignal = Schema.decodeUnknownSync(ReleaseSignalView);
const decodeClassification = Schema.decodeUnknownSync(ClassificationView);

const actionPath = (id: string, rest = "") => `/actions/${encodeURIComponent(id)}${rest}`;
const contentPath = (network: string, release: string, rest = "") =>
  `/releases/${encodeURIComponent(network)}/${encodeURIComponent(release)}${rest}`;
const releaseIdPath = (releaseId: string, rest: string) =>
  `/deploy/releases/${encodeURIComponent(releaseId)}${rest}`;

export function makeDeployClient(call: BackendCall) {
  return {
    /** The open actions on every network where the member holds `deploy`, newest first. */
    actions: () => call("GET", "/actions", decodeActions),
    action: (id: string) => call("GET", actionPath(id), decodeAction),
    confirm: (id: string, request: ConfirmRequest) =>
      call("POST", actionPath(id, "/confirm"), decodeAction, { body: request }),
    /** Only before the first confirmation. The action gets a new parameter hash. */
    schedule: (id: string, startAt: string) =>
      call("POST", actionPath(id, "/schedule"), decodeAction, { body: { startAt } }),
    /** Says the member is watching a scheduled action whose time has come. */
    watch: (id: string) => call("POST", actionPath(id, "/watch"), decodeAction),
    /** A pending action, which runs once enough members confirm it. */
    proposeRollback: ({ network, slot, reason }: RollbackRequest) =>
      call("POST", "/actions", decodeAction, {
        body: {
          kind: "rollback",
          network,
          environment: "production",
          releasesBack: 1,
          details: { scope: slot, reason },
        },
      }),
    releaseState: (network: string) =>
      call("GET", "/releases", decodeState, { query: { network } }),
    /** Every network the member can deploy, with its players and how its servers report. */
    overview: () => call("GET", "/deploy/overview", decodeOverview),
    /** A network's releases, newest first. */
    releases: (network: string) =>
      call("GET", "/deploy/releases", decodeReleases, { query: { network } }),
    /** 404 for a release no promotion set made. */
    promotion: (releaseId: string) =>
      call("GET", releaseIdPath(releaseId, "/promotion"), decodePromotion),
    /** 409 for a release that has not reached the environment. */
    signal: (releaseId: string, environment: "staging" | "production") =>
      call("GET", releaseIdPath(releaseId, "/signal"), decodeSignal, { query: { environment } }),
    /** Keeps the result as pending until a deployer accepts it. 429 within 10 minutes of the last run. */
    reclassify: (releaseId: string) =>
      call("POST", releaseIdPath(releaseId, "/classify"), decodeClassification),
    /** Sets confirmers for actions proposed from now on. 409 when nothing is pending. */
    acceptClassification: (releaseId: string) =>
      call("POST", releaseIdPath(releaseId, "/classify/accept"), decodeClassification),
    releaseContent: (network: string, release: string) =>
      call("GET", contentPath(network, release), decodeContent),
    /** 404 before a draft exists. */
    changelog: (releaseId: string) =>
      call("GET", releaseIdPath(releaseId, "/changelog"), decodeChangelog),
    /** Drafts it from the release's own pull requests. 409 once a deployer edited it. */
    draftChangelog: (releaseId: string) =>
      call("POST", releaseIdPath(releaseId, "/changelog/draft"), decodeChangelog),
    /** Blank text goes back to the draft. */
    saveChangelog: (releaseId: string, text: string) =>
      call("PUT", releaseIdPath(releaseId, "/changelog"), decodeChangelog, { body: { text } }),
  };
}

export type DeployClient = ReturnType<typeof makeDeployClient>;
