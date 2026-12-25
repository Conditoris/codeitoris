import * as Schema from "effect/Schema";

import { LOCAL_API_PREFIX } from "./localApi.ts";

/**
 * TestPilot as the app sees it: the backend's `/v1/testpilot` views, the `testpilot` bridge call on
 * the board stream, and the environment server's own `/api/conditoris/testpilot` routes. See plan
 * section 7.9 and the backend's `docs/testpilot.md`.
 */

export const TESTPILOT_LOCAL_PREFIX = `${LOCAL_API_PREFIX}/testpilot`;

/** What the backend asks this machine's bridge to do. Only the fields the action needs are set. */
export const BridgeRequest = Schema.Struct({
  action: Schema.String,
  instance: Schema.String,
  account: Schema.optionalKey(Schema.NullOr(Schema.String)),
  server: Schema.optionalKey(Schema.NullOr(Schema.String)),
  allow: Schema.optionalKey(Schema.Array(Schema.String)),
  method: Schema.optionalKey(Schema.NullOr(Schema.String)),
  path: Schema.optionalKey(Schema.NullOr(Schema.String)),
  body: Schema.optionalKey(Schema.Unknown),
});
export type BridgeRequest = typeof BridgeRequest.Type;

/** The data of a `testpilot` event. Answer it at `POST /v1/testpilot/bridge/{id}`. */
export const BridgeCallView = Schema.Struct({ id: Schema.String, request: BridgeRequest });
export type BridgeCallView = typeof BridgeCallView.Type;

export const InstanceView = Schema.Struct({
  instance: Schema.String,
  /** `starting` or `running`. */
  state: Schema.String,
  address: Schema.NullOr(Schema.String),
  onThisMachine: Schema.Boolean,
  startedAt: Schema.String,
});
export type InstanceView = typeof InstanceView.Type;

export const AccountView = Schema.Struct({
  uuid: Schema.String,
  name: Schema.String,
  onThisMachine: Schema.Boolean,
  holder: Schema.optionalKey(Schema.NullOr(Schema.String)),
  holderSession: Schema.optionalKey(Schema.NullOr(Schema.String)),
  queue: Schema.optionalKey(Schema.Array(Schema.String)),
  instance: Schema.optionalKey(Schema.NullOr(InstanceView)),
});
export type AccountView = typeof AccountView.Type;

export const AccountsView = Schema.Struct({
  accounts: Schema.Array(AccountView),
  instanceCap: Schema.Number,
  refused: Schema.optionalKey(Schema.Number),
  /** Why agents do not see the `testpilot_*` tools yet. */
  toolsHidden: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type AccountsView = typeof AccountsView.Type;

export const MachineView = Schema.Struct({ instanceCap: Schema.Number });
export type MachineView = typeof MachineView.Type;

export const MIN_INSTANCE_CAP = 1;
export const MAX_INSTANCE_CAP = 8;

/** `in_game`, `holding`, `waiting_for_account` or `waiting_for_slot`. */
export const ClientActivityView = Schema.Struct({
  state: Schema.String,
  member: Schema.String,
  purpose: Schema.String,
  account: Schema.optionalKey(Schema.NullOr(Schema.String)),
  uuid: Schema.optionalKey(Schema.NullOr(Schema.String)),
  sessionId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  address: Schema.optionalKey(Schema.NullOr(Schema.String)),
  position: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});
export type ClientActivityView = typeof ClientActivityView.Type;

export const LiveView = Schema.Struct({ clients: Schema.Array(ClientActivityView) });
export type LiveView = typeof LiveView.Type;

export const LiveStateView = Schema.Struct({
  account: Schema.String,
  state: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  at: Schema.String,
});
export type LiveStateView = typeof LiveStateView.Type;

/** Where installing the `testpilot` launcher stands. `launcherFound` says whether there is one. */
export const LauncherInstallStep = Schema.Union([
  Schema.Struct({ state: Schema.Literal("idle") }),
  Schema.Struct({ state: Schema.Literal("installing") }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export type LauncherInstallStep = typeof LauncherInstallStep.Type;

/** Where finding or installing Prism Launcher stands. */
export const PrismStep = Schema.Union([
  Schema.Struct({ state: Schema.Literal("unknown") }),
  Schema.Struct({ state: Schema.Literal("checking") }),
  Schema.Struct({ state: Schema.Literal("missing"), pinned: Schema.NullOr(Schema.String) }),
  Schema.Struct({
    state: Schema.Literal("installing"),
    /** Null until the download reports its size. */
    percent: Schema.NullOr(Schema.Number),
    megabytes: Schema.NullOr(Schema.Number),
  }),
  Schema.Struct({ state: Schema.Literal("found"), path: Schema.String }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export type PrismStep = typeof PrismStep.Type;

/** Where the Microsoft sign-in in Prism's own window stands. */
export const SignInStep = Schema.Union([
  Schema.Struct({ state: Schema.Literal("idle") }),
  Schema.Struct({ state: Schema.Literal("open") }),
  /** Prism was open already, so the sign-in happens in that window and is read on refresh. */
  Schema.Struct({ state: Schema.Literal("already-open") }),
  Schema.Struct({ state: Schema.Literal("added"), names: Schema.Array(Schema.String) }),
  Schema.Struct({ state: Schema.Literal("cancelled") }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export type SignInStep = typeof SignInStep.Type;

export const LocalAccount = Schema.Struct({
  name: Schema.String,
  uuid: Schema.String,
  microsoft: Schema.Boolean,
});
export type LocalAccount = typeof LocalAccount.Type;

export const AccountsStep = Schema.Union([
  Schema.Struct({ state: Schema.Literal("unknown") }),
  Schema.Struct({ state: Schema.Literal("loading") }),
  Schema.Struct({
    state: Schema.Literal("loaded"),
    accounts: Schema.Array(LocalAccount),
    /** Why the backend did not take the list, or null once it has. */
    reportError: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ state: Schema.Literal("failed"), message: Schema.String }),
]);
export type AccountsStep = typeof AccountsStep.Type;

/** A game client this machine's bridge started and still knows about. */
export const LocalInstance = Schema.Struct({
  id: Schema.String,
  account: Schema.String,
  phase: Schema.Literals(["starting", "running", "crashed"]),
  /** The mod's connection state: `menu`, `connecting`, `configuring` or `playing`. */
  connection: Schema.NullOr(Schema.String),
  address: Schema.NullOr(Schema.String),
  /** Why it failed to start or stopped, for `crashed` and for a failed start. */
  error: Schema.NullOr(Schema.String),
});
export type LocalInstance = typeof LocalInstance.Type;

/** `GET /api/conditoris/testpilot/status`: first-run steps and this machine's clients. */
export const TestPilotStatus = Schema.Struct({
  /** TestPilot runs on Windows only for now. */
  platformSupported: Schema.Boolean,
  launcherFound: Schema.Boolean,
  launcherInstall: LauncherInstallStep,
  prism: PrismStep,
  signIn: SignInStep,
  accounts: AccountsStep,
  instances: Schema.Array(LocalInstance),
});
export type TestPilotStatus = typeof TestPilotStatus.Type;
