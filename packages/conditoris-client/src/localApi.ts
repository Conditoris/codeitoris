import * as Schema from "effect/Schema";

import { SessionView } from "./schemas.ts";

/**
 * The environment server's `/api/conditoris` routes, which the web app calls. The backend session
 * token stays on the environment server, so nothing here carries it.
 */
export const LOCAL_API_PREFIX = "/api/conditoris";
/** Requests under this prefix go to the backend's `/v1`, with this machine's session attached. */
export const LOCAL_PROXY_PREFIX = `${LOCAL_API_PREFIX}/v1`;

export const SignInFailureReason = Schema.Literals([
  "backend-unreachable",
  "backend-error",
  "sign-in-unsupported",
  "port-unavailable",
  "browser-timeout",
  "denied",
  "code-rejected",
]);
export type SignInFailureReason = typeof SignInFailureReason.Type;

export const SignInAttempt = Schema.Union([
  Schema.Struct({ phase: Schema.Literal("idle") }),
  Schema.Struct({
    phase: Schema.Literal("waiting"),
    /** Opened in the browser. The person can open it again if they closed the tab. */
    authorizeUrl: Schema.String,
    /** ISO-8601. The listener stops waiting at this time. */
    expiresAt: Schema.String,
  }),
  Schema.Struct({ phase: Schema.Literal("exchanging") }),
  Schema.Struct({
    phase: Schema.Literal("failed"),
    reason: SignInFailureReason,
    message: Schema.String,
  }),
]);
export type SignInAttempt = typeof SignInAttempt.Type;

export const AccountState = Schema.Union([
  Schema.Struct({ state: Schema.Literal("no-backend") }),
  Schema.Struct({
    state: Schema.Literal("signed-out"),
    /** Why the last session ended, when the backend ended it rather than the person. */
    endedReason: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    state: Schema.Literal("signed-in"),
    /** Null until the backend has answered once since the environment server started. */
    session: Schema.NullOr(SessionView),
  }),
]);
export type AccountState = typeof AccountState.Type;

export const Reachability = Schema.Union([
  Schema.Struct({ reachable: Schema.Literal(true), checkedAt: Schema.String }),
  Schema.Struct({
    reachable: Schema.Literal(false),
    message: Schema.String,
    checkedAt: Schema.String,
    /** When the backend was last answering, so the page can say how old its data is. */
    lastReachableAt: Schema.NullOr(Schema.String),
  }),
]);
export type Reachability = typeof Reachability.Type;

export const CodeitorisStatus = Schema.Struct({
  backendUrl: Schema.NullOr(Schema.String),
  account: AccountState,
  /** Null until a backend address is set. */
  reachability: Schema.NullOr(Reachability),
  signIn: SignInAttempt,
});
export type CodeitorisStatus = typeof CodeitorisStatus.Type;

export const SetBackendRequest = Schema.Struct({ url: Schema.NullOr(Schema.String) });
export type SetBackendRequest = typeof SetBackendRequest.Type;

/** Problem document the local routes answer with, the same shape as the backend's. */
export const LocalProblem = Schema.Struct({
  title: Schema.String,
  status: Schema.Number,
  code: Schema.String,
  detail: Schema.String,
});
export type LocalProblem = typeof LocalProblem.Type;
