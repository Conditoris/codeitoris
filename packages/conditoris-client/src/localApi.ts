import * as Schema from "effect/Schema";

import { SessionView } from "./schemas.ts";

/**
 * The environment server's `/api/conditoris` routes, which the web app calls. The backend session
 * token stays on the environment server, so nothing here carries it.
 */
export const LOCAL_API_PREFIX = "/api/conditoris";
/** Requests under this prefix go to the backend's `/v1`, with this machine's session attached. */
export const LOCAL_PROXY_PREFIX = `${LOCAL_API_PREFIX}/v1`;
/** The `mcpServers` key the server writes on sign-in and removes on sign-out. */
export const CODEITORIS_MCP_SERVER = "codeitoris";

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

/**
 * The folder server projects are set up in, inside the worktree folder from settings. Null when
 * that setting names no folder this machine can use.
 */
export const ServerProjectsRoot = Schema.Struct({ root: Schema.NullOr(Schema.String) });
export type ServerProjectsRoot = typeof ServerProjectsRoot.Type;

/**
 * The desktop app's sign-in handoff, for an environment server on another machine. The desktop
 * listens for the browser on the person's machine and passes the server only what the exchange
 * needs: the address the browser returned to, the attempt's state and the code. The PKCE verifier
 * never leaves the server.
 */
export const SignInReturnAddress = Schema.Struct({ redirectUri: Schema.String });
export type SignInReturnAddress = typeof SignInReturnAddress.Type;

export const SignInReturnTo = Schema.Struct({ redirectUri: Schema.String, state: Schema.String });
export type SignInReturnTo = typeof SignInReturnTo.Type;

export const StartSignInRequest = Schema.Struct({ returnTo: Schema.optionalKey(SignInReturnTo) });
export type StartSignInRequest = typeof StartSignInRequest.Type;

/** What the browser brought back: a code, or the platform's reason for not giving one. */
export const CallbackResult = Schema.Union([
  Schema.TaggedStruct("Code", { code: Schema.String }),
  Schema.TaggedStruct("Refused", {
    error: Schema.String,
    description: Schema.NullOr(Schema.String),
  }),
]);
export type CallbackResult = typeof CallbackResult.Type;

export const SignInReturn = Schema.Struct({ state: Schema.String, result: CallbackResult });
export type SignInReturn = typeof SignInReturn.Type;

/** How the sign-in ended, shown on the page the browser lands on. */
export const CallbackOutcome = Schema.Struct({ signedIn: Schema.Boolean, message: Schema.String });
export type CallbackOutcome = typeof CallbackOutcome.Type;

export const SetBackendRequest = Schema.Struct({ url: Schema.NullOr(Schema.String) });
export type SetBackendRequest = typeof SetBackendRequest.Type;

/**
 * A new thread that should join a task: the server passes `taskId` to the thread's first
 * `session_open`, so the backend puts the session on the task and tells its owner.
 */
export const ThreadTaskRequest = Schema.Struct({ thread: Schema.String, taskId: Schema.String });
export type ThreadTaskRequest = typeof ThreadTaskRequest.Type;

/** A thread with no backend session yet, and the folder it works in, to register now. */
export const SessionOpenRequest = Schema.Struct({ thread: Schema.String, folder: Schema.String });
export type SessionOpenRequest = typeof SessionOpenRequest.Type;

/** Problem document the local routes answer with, the same shape as the backend's. */
export const LocalProblem = Schema.Struct({
  title: Schema.String,
  status: Schema.Number,
  code: Schema.String,
  detail: Schema.String,
});
export type LocalProblem = typeof LocalProblem.Type;
