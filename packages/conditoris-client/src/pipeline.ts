import * as Schema from "effect/Schema";

import { type BackendCall, ConfirmerRequirement, PendingActionView } from "./deploy.ts";

/**
 * Bodies of the backend's `/v1/pipeline` routes, which the State page reads: every change by the
 * stage it has reached, and the moves that take changes to the next one. See plan section 8.10.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const ChangeKind = Schema.Literals(["fix", "feature", "chore"]);
export type ChangeKind = typeof ChangeKind.Type;

export const Stage = Schema.Literals(["ready", "staging", "production"]);
export type Stage = typeof Stage.Type;

/** One merged pull request in one stage. It is listed once, however many networks it reaches. */
export const ChangeView = Schema.Struct({
  /** `owner/name#46`. */
  id: Schema.String,
  /** What changed, in plain words. The cleaned pull request title until one is drafted. */
  title: Schema.String,
  kind: ChangeKind,
  /** Changes with the same bundle are one build, so they move together. */
  bundle: Schema.String,
  repo: Schema.String,
  number: Schema.Number,
  url: Schema.String,
  author: Schema.String,
  mergedAt: Schema.String,
  /** Where it runs, such as `Every server` or `Survival servers`. */
  servers: Schema.String,
  /** Slugs of the networks it reaches from this stage. */
  networks: Schema.Array(Schema.String),
});
export type ChangeView = typeof ChangeView.Type;

export const BundleView = Schema.Struct({
  /** The repository, as `owner/name`. */
  id: Schema.String,
  /** `Commons`. */
  name: Schema.String,
  /** True when more than one network runs it. */
  shared: Schema.Boolean,
  changes: Schema.Number,
  servers: Schema.String,
  networks: Schema.Array(Schema.String),
  /** Bundles that have to move with this one or before it. */
  needs: Schema.Array(Schema.String),
  /** What a person has to know or do before it moves, one plain line each. */
  notes: Schema.Array(Schema.String),
});
export type BundleView = typeof BundleView.Type;

export const StageView = Schema.Struct({
  stage: Stage,
  changes: Schema.Array(ChangeView),
  bundles: Schema.Array(BundleView),
});
export type StageView = typeof StageView.Type;

export const PipelineNetwork = Schema.Struct({
  slug: Schema.String,
  displayName: Schema.String,
  /** Whether the viewer holds `deploy` there. */
  canDeploy: Schema.Boolean,
});
export type PipelineNetwork = typeof PipelineNetwork.Type;

export const MoveStep = Schema.Struct({
  name: Schema.String,
  state: Schema.Literals(["waiting", "running", "done", "failed"]),
  /** Players on these servers now. Null when the heartbeats cannot say. */
  players: optional(Schema.Number),
  note: optional(Schema.String),
});
export type MoveStep = typeof MoveStep.Type;

/**
 * Changes on their way to the next stage of one network, from the person who asked for it to the last
 * server. One click that reaches two networks makes two moves, since each network approves its own.
 */
export const MoveView = Schema.Struct({
  id: Schema.String,
  /** The same for every move one request started, one per network. */
  group: Schema.String,
  to: Schema.Literals(["staging", "production"]),
  network: Schema.String,
  bundles: Schema.Array(Schema.String),
  /** A stopped move ends `cancelled`, with `attention` saying who stopped it and where. */
  state: Schema.Literals([
    "approval",
    "scheduled",
    "running",
    "paused",
    "done",
    "failed",
    "cancelled",
  ]),
  steps: Schema.Array(MoveStep),
  /** The approval it waits for or had. Confirm, schedule and watch it through `/v1/actions`. */
  action: optional(PendingActionView),
  release: optional(Schema.String),
  startedBy: Schema.String,
  createdAt: Schema.String,
  /** Why it stopped or what it waits for, for a person to read. */
  attention: optional(Schema.String),
});
export type MoveView = typeof MoveView.Type;

export const PipelineView = Schema.Struct({
  builtAt: Schema.String,
  /** False while the backend reads no pull requests, so the stages are unknown and not empty. */
  pullRequestsConnected: Schema.Boolean,
  networks: Schema.Array(PipelineNetwork),
  /** Always ready, staging, production. */
  stages: Schema.Array(StageView),
  /** Moves that are open, and those finished in the last day, newest first. */
  moves: Schema.Array(MoveView),
  /** One plain line each. */
  problems: Schema.Array(Schema.String),
});
export type PipelineView = typeof PipelineView.Type;

export interface MoveRequest {
  readonly to: "staging" | "production";
  readonly bundles: ReadonlyArray<string>;
  readonly networks: ReadonlyArray<string>;
}

/** When a production move could start, and why that time. */
export const MoveTime = Schema.Struct({
  /** Null for now. */
  at: optional(Schema.String),
  label: Schema.String,
  note: Schema.String,
  suggested: Schema.Boolean,
});
export type MoveTime = typeof MoveTime.Type;

/** What a move would do to one network. It saves nothing. */
export const MovePlan = Schema.Struct({
  network: Schema.String,
  bundles: Schema.Array(Schema.String),
  steps: Schema.Array(MoveStep),
  confirmers: ConfirmerRequirement,
  /** Why it can't start as asked. Empty when it can. */
  blockers: Schema.Array(Schema.String),
  /** Advice, such as restarting empty servers first. */
  tips: Schema.Array(Schema.String),
  /** Empty for staging. */
  times: Schema.Array(MoveTime),
});
export type MovePlan = typeof MovePlan.Type;

const decodePipeline = Schema.decodeUnknownSync(PipelineView);
const decodePlans = Schema.decodeUnknownSync(Schema.Array(MovePlan));
const decodeMoves = Schema.decodeUnknownSync(Schema.Array(MoveView));
const decodeMove = Schema.decodeUnknownSync(MoveView);

const movePath = (id: string, rest = "") => `/pipeline/moves/${encodeURIComponent(id)}${rest}`;

export function makePipelineClient(call: BackendCall) {
  return {
    pipeline: () => call("GET", "/pipeline", decodePipeline),
    /** One plan per network. Saves nothing. */
    plan: (request: MoveRequest) => call("POST", "/pipeline/plan", decodePlans, { body: request }),
    /** One move per network, each waiting for its approval. 409 while a blocker stands. */
    start: (request: MoveRequest) =>
      call("POST", "/pipeline/moves", decodeMoves, { body: request }),
    move: (id: string) => call("GET", movePath(id), decodeMove),
    /**
     * Cancels a move still waiting for approval or for its start time by rejecting its action. 409
     * once it started.
     */
    cancel: (id: string, reason?: string) =>
      call("POST", movePath(id, "/cancel"), decodeMove, {
        body: reason === undefined ? {} : { reason },
      }),
    /** Ends a running or paused move once the step running now finishes. 409 when it isn't running. */
    stop: (id: string) => call("POST", movePath(id, "/stop"), decodeMove),
    /** Stops before the next server. The one restarting finishes. */
    pause: (id: string) => call("POST", movePath(id, "/pause"), decodeMove),
    resume: (id: string) => call("POST", movePath(id, "/resume"), decodeMove),
  };
}

export type PipelineClient = ReturnType<typeof makePipelineClient>;
