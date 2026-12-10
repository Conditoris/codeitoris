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
  // TODO(api): make it required once the backend sends it. Conditoris/codeitoris-backend#43
  /** Whether the viewer holds `deploy` on this action's network now. */
  viewerCanDeploy: Schema.optionalKey(Schema.Boolean),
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
  release: Schema.String,
  classification: optional(ClassificationView),
  changelog: optional(ChangelogView),
});
export type ReleaseContentView = typeof ReleaseContentView.Type;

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

const actionPath = (id: string, rest = "") => `/actions/${encodeURIComponent(id)}${rest}`;
const contentPath = (network: string, release: string, rest = "") =>
  `/releases/${encodeURIComponent(network)}/${encodeURIComponent(release)}${rest}`;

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
    releaseState: (network: string) =>
      call("GET", "/releases", decodeState, { query: { network } }),
    releaseContent: (network: string, release: string) =>
      call("GET", contentPath(network, release), decodeContent),
    /** Blank text goes back to the draft. */
    saveChangelog: (network: string, release: string, text: string) =>
      call("PUT", contentPath(network, release, "/changelog"), decodeChangelog, {
        body: { text },
      }),
  };
}

export type DeployClient = ReturnType<typeof makeDeployClient>;
