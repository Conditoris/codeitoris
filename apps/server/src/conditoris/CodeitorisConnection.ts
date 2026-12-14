// @effect-diagnostics nodeBuiltinImport:off - The machine's host name labels its backend session.
import * as NodeOS from "node:os";

import { BackendUrlError, parseBackendUrl } from "@conditoris/client/backendUrl";
import { type BackendClient, makeBackendClient } from "@conditoris/client/client";
import {
  type AccountState,
  type CallbackOutcome,
  type CallbackResult,
  type CodeitorisStatus,
  type Reachability,
  type SignInAttempt,
  type SignInReturn,
  type SignInReturnTo,
  CODEITORIS_MCP_SERVER,
} from "@conditoris/client/localApi";
import {
  buildAuthorizeUrl,
  createPkcePair,
  isReturnAddressFor,
  isSignInState,
  type LoopbackRedirect,
  loopbackRedirect,
  randomToken,
} from "@conditoris/client/pkce";
import {
  type BackendError,
  CODE_REJECTED,
  isBackendProblem,
  isBackendUnreachable,
  isSessionEnded,
} from "@conditoris/client/problem";
import {
  type LoopbackListener,
  OUTCOME_WAIT,
  openLoopbackListener,
  STILL_FINISHING,
} from "@conditoris/client/loopbackCallback";
import type { SessionView, SignInConfig } from "@conditoris/client/schemas";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";

import * as ServerSettings from "../serverSettings.ts";
import { openBackendSession } from "./backendSessionOpen.ts";
import { rememberThreadTask, takeThreadTask } from "./threadTasks.ts";
import { codeitorisMcpServer, registerCodeitorisSession } from "./codeitorisMcpServer.ts";
import { CodeitorisStore, type PendingRevoke } from "./CodeitorisStore.ts";

/** A local route was asked for something it can't do. Becomes a problem response. */
export class CodeitorisRequestError extends Schema.TaggedError<CodeitorisRequestError>()(
  "CodeitorisRequestError",
  { status: Schema.Number, code: Schema.String, detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

export interface ActiveSession {
  readonly client: BackendClient;
  readonly baseUrl: URL;
  readonly token: string;
}

export class CodeitorisConnection extends Context.Service<
  CodeitorisConnection,
  {
    /** `refresh` skips the short cache of the backend's last answer, for a retry button. */
    readonly status: (options?: { readonly refresh?: boolean }) => Effect.Effect<CodeitorisStatus>;
    readonly setBackendUrl: (
      raw: string | null,
    ) => Effect.Effect<CodeitorisStatus, CodeitorisRequestError>;
    /** Where the browser must return, for the desktop app to listen there itself. */
    readonly signInReturnAddress: Effect.Effect<string, CodeitorisRequestError>;
    /**
     * Without `returnTo` this server listens for the browser. With it, the desktop app on the
     * person's machine listens and hands the result over through `returnSignIn`.
     */
    readonly startSignIn: (
      returnTo?: SignInReturnTo,
    ) => Effect.Effect<CodeitorisStatus, CodeitorisRequestError>;
    /** The desktop app's handoff for the attempt with this state. Answers what the tab shows. */
    readonly returnSignIn: (
      handoff: SignInReturn,
    ) => Effect.Effect<CallbackOutcome, CodeitorisRequestError>;
    readonly cancelSignIn: Effect.Effect<CodeitorisStatus>;
    readonly signOut: Effect.Effect<CodeitorisStatus>;
    /** The signed-in backend, for the proxy. */
    readonly activeSession: Effect.Effect<ActiveSession | null>;
    /**
     * The backend refused `token` as ended. Forgets the session only if it still uses that
     * token, since a request sent before a new sign-in can come back after it.
     */
    readonly endSession: (reason: string, token: string) => Effect.Effect<void>;
    /** Has `thread`'s session join `taskId` when it opens, across a restart of this server. */
    readonly rememberThreadTask: (
      thread: string,
      taskId: string,
    ) => Effect.Effect<void, CodeitorisRequestError>;
  }
>()("t3/conditoris/CodeitorisConnection") {}

export interface ConnectionOptions {
  readonly fetch?: typeof globalThis.fetch;
  /** 0 lets the OS choose. Tests pin it to check a busy port. */
  readonly loopbackPort?: number;
  readonly callbackTimeout?: Duration.Input;
  readonly deviceLabel?: string;
}

// A backend that stays away this long, or keeps failing, is not going to take the sign-out; the
// session expires on its side anyway.
const MAX_REVOKE_AGE = Duration.days(30);
const MAX_REVOKE_ATTEMPTS = 50;

// A closed tab never calls back, so the listener gives up after this long.
const DEFAULT_CALLBACK_TIMEOUT = Duration.minutes(5);
// The web app polls status while it shows the page; the backend is asked at most this often.
const PROBE_CACHE = Duration.seconds(10);
const IDLE: SignInAttempt = { phase: "idle" };
const isBackendUrlError = Schema.is(BackendUrlError);

interface Probe {
  readonly at: number;
  readonly baseUrl: string;
  readonly token: string | null;
  readonly reachability: Reachability;
}

const failedAttempt = (
  reason: Extract<SignInAttempt, { phase: "failed" }>["reason"],
  message: string,
): SignInAttempt => ({ phase: "failed", reason, message });

/** The message and reason for a backend failure during sign-in. */
function signInFailure(error: BackendError): SignInAttempt {
  if (isBackendUnreachable(error)) {
    return failedAttempt(
      "backend-unreachable",
      `${error.message} Check the address and that the backend is running, then try again.`,
    );
  }
  if (isBackendProblem(error) && error.code === CODE_REJECTED) {
    return failedAttempt(
      "code-rejected",
      "The sign-in code expired or was already used before Codeitoris could redeem it. Sign in again.",
    );
  }
  return failedAttempt("backend-error", error.message);
}

function isUsableAuthorizationEndpoint(raw: string): boolean {
  if (!URL.canParse(raw)) return false;
  const url = new URL(raw);
  return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1");
}

const deniedMessage = (error: string, description: string | null) =>
  error === "access_denied"
    ? "Sign-in was declined in the browser. Sign in again to approve it."
    : `The platform refused the sign-in (${error})${description ? `: ${description}` : "."} Sign in again.`;

interface RunningAttempt {
  readonly id: number;
  readonly fiber: Fiber.Fiber<void>;
  /** Closed here too: a fiber interrupted before it starts never runs its own cleanup. */
  readonly listenerScope: Scope.Closeable;
}

interface RelayedAttempt {
  readonly state: string;
  readonly callback: Deferred.Deferred<CallbackResult>;
  readonly outcome: Deferred.Deferred<CallbackOutcome>;
}

type PreparedSignIn =
  | {
      readonly _tag: "Ready";
      readonly baseUrl: URL;
      readonly config: SignInConfig;
      readonly redirect: LoopbackRedirect;
    }
  | { readonly _tag: "Failed"; readonly attempt: SignInAttempt };

const make = Effect.fn("CodeitorisConnection.make")(function* (options: ConnectionOptions = {}) {
  const store = yield* CodeitorisStore;
  const settings = yield* ServerSettings.ServerSettingsService;
  const serviceScope = yield* Effect.scope;
  const lock = yield* Semaphore.make(1);

  const attempt = yield* Ref.make<SignInAttempt>(IDLE);
  // Tagged with the attempt, so an attempt that ends late never clears a newer one.
  const attemptFiber = yield* Ref.make<RunningAttempt | null>(null);
  const attemptIds = yield* Ref.make(0);
  const relayed = yield* Ref.make<RelayedAttempt | null>(null);
  const endedReason = yield* Ref.make<string | null>(null);
  const lastSession = yield* Ref.make<SessionView | null>(null);
  const lastReachableAt = yield* Ref.make<string | null>(null);
  const probe = yield* Ref.make<Probe | null>(null);

  const deviceLabel = (options.deviceLabel ?? NodeOS.hostname()).slice(0, 100) || "Codeitoris";
  const clientFor = (baseUrl: URL, token?: string) =>
    makeBackendClient({
      baseUrl,
      token,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

  const currentBackend = store.readBackendUrl.pipe(
    Effect.map((raw) => {
      if (raw === null) return null;
      const parsed = parseBackendUrl(raw);
      return isBackendUrlError(parsed) ? null : parsed;
    }),
    Effect.orElseSucceed(() => null),
  );
  const currentToken = store.readToken.pipe(Effect.orElseSucceed(() => null));

  const writeMcpServer = (entry: ReturnType<typeof codeitorisMcpServer> | null) =>
    settings.updateSettings({ mcpServers: { [CODEITORIS_MCP_SERVER]: entry } }).pipe(
      Effect.asVoid,
      Effect.catch((cause) =>
        Effect.logWarning("Codeitoris could not update its MCP server entry.", { cause }),
      ),
    );

  const clearSession = Effect.gen(function* () {
    yield* store
      .writeToken(null)
      .pipe(
        Effect.catch((cause) =>
          Effect.logWarning("Codeitoris could not forget its session.", { cause }),
        ),
      );
    yield* writeMcpServer(null);
    yield* Ref.set(lastSession, null);
    yield* Ref.set(probe, null);
  });

  // Writes to the queue share one lock so a retry never writes back over a new sign-out. Network
  // calls stay outside it, so a sign-out never waits on retries to a backend that is down.
  const revokeLock = yield* Semaphore.make(1);
  const retrying = yield* Ref.make(false);
  const readPendingRevokes = store.readPendingRevokes.pipe(
    Effect.catch((cause) =>
      Effect.logWarning("Codeitoris could not read the sign-outs it owes the backend.", {
        cause,
      }).pipe(Effect.as([] as ReadonlyArray<PendingRevoke>)),
    ),
  );
  const savePendingRevokes = (pending: ReadonlyArray<PendingRevoke>) =>
    store.writePendingRevokes(pending).pipe(
      Effect.catch((cause) =>
        Effect.logWarning("Codeitoris could not save the sign-outs it owes the backend.", {
          cause,
        }),
      ),
    );
  const hasPendingRevokes = yield* Ref.make(true);

  /** True once the backend no longer holds the session: it confirmed, or it was already gone. */
  const revoke = Effect.fn("CodeitorisConnection.revoke")(function* (revocation: {
    readonly backendUrl: string;
    readonly token: string;
  }) {
    const baseUrl = parseBackendUrl(revocation.backendUrl);
    if (isBackendUrlError(baseUrl)) return true;
    const result = yield* Effect.result(clientFor(baseUrl, revocation.token).signOut());
    if (result._tag === "Success" || isSessionEnded(result.failure)) return true;
    yield* Effect.logWarning("The Codeitoris backend has not confirmed a sign-out yet.", {
      cause: result.failure.message,
    });
    return false;
  });

  const queueRevoke = (backendUrl: string, token: string) =>
    revokeLock.withPermits(1)(
      Effect.gen(function* () {
        const queued: PendingRevoke = { backendUrl, token, queuedAt: yield* nowIso, attempts: 0 };
        yield* savePendingRevokes([...(yield* readPendingRevokes), queued]);
        yield* Ref.set(hasPendingRevokes, true);
      }),
    );

  const isGivenUp = (revocation: PendingRevoke, now: number) =>
    revocation.attempts >= MAX_REVOKE_ATTEMPTS ||
    !(Date.parse(revocation.queuedAt) + Duration.toMillis(MAX_REVOKE_AGE) > now);

  const retryOnce = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const settled = new Set<string>();
    const failed = new Set<string>();
    for (const revocation of yield* readPendingRevokes) {
      if (isGivenUp(revocation, now)) {
        yield* Effect.logWarning(
          "Codeitoris stopped retrying a sign-out the backend never heard.",
          {
            backendUrl: revocation.backendUrl,
            queuedAt: revocation.queuedAt,
            attempts: revocation.attempts,
          },
        );
        settled.add(revocation.token);
      } else if (yield* revoke(revocation)) {
        settled.add(revocation.token);
      } else {
        failed.add(revocation.token);
      }
    }
    yield* revokeLock.withPermits(1)(
      Effect.gen(function* () {
        // Read again: a sign-out may have queued another token while this one was calling.
        const remaining = (yield* readPendingRevokes)
          .filter((revocation) => !settled.has(revocation.token))
          .map((revocation) =>
            failed.has(revocation.token)
              ? { ...revocation, attempts: revocation.attempts + 1 }
              : revocation,
          );
        if (settled.size > 0 || failed.size > 0) yield* savePendingRevokes(remaining);
        yield* Ref.set(hasPendingRevokes, remaining.length > 0);
      }),
    );
  });

  const retryPendingRevokes = Effect.gen(function* () {
    if (!(yield* Ref.get(hasPendingRevokes))) return;
    // One retry at a time; another trigger finds the queue again on the next status check.
    if (yield* Ref.getAndSet(retrying, true)) return;
    yield* retryOnce.pipe(Effect.ensuring(Ref.set(retrying, false)));
  });
  const retryPendingRevokesInBackground = retryPendingRevokes.pipe(
    Effect.forkIn(serviceScope),
    Effect.asVoid,
  );

  const endSession = (reason: string, rejected: string) =>
    lock.withPermits(1)(
      Effect.gen(function* () {
        if ((yield* currentToken) !== rejected) return;
        yield* Effect.logInfo("The Codeitoris backend ended this machine's session.", { reason });
        yield* clearSession;
        yield* Ref.set(endedReason, reason);
      }),
    );

  const reachable = (at: string): Effect.Effect<Reachability> =>
    Ref.set(lastReachableAt, at).pipe(
      Effect.andThen(retryPendingRevokesInBackground),
      Effect.as({ reachable: true as const, checkedAt: at }),
    );
  const unreachable = (message: string, at: string): Effect.Effect<Reachability> =>
    Effect.map(Ref.get(lastReachableAt), (last) => ({
      reachable: false as const,
      message,
      checkedAt: at,
      lastReachableAt: last,
    }));

  const runProbe = Effect.fn("CodeitorisConnection.runProbe")(function* (
    baseUrl: URL,
    token: string | null,
  ) {
    const at = yield* nowIso;
    if (token === null) {
      const health = yield* Effect.result(clientFor(baseUrl).health());
      return health._tag === "Success"
        ? yield* reachable(at)
        : yield* unreachable(health.failure.message, at);
    }
    const current = yield* Effect.result(clientFor(baseUrl, token).currentSession());
    if (current._tag === "Success") {
      yield* Ref.set(lastSession, current.success);
      return yield* reachable(at);
    }
    if (isSessionEnded(current.failure)) {
      yield* endSession(current.failure.message, token);
      return yield* reachable(at);
    }
    return yield* unreachable(current.failure.message, at);
  });

  const reachabilityOf = Effect.fn("CodeitorisConnection.reachabilityOf")(function* (
    baseUrl: URL,
    token: string | null,
    refresh: boolean,
  ) {
    const now = yield* Clock.currentTimeMillis;
    const cached = yield* Ref.get(probe);
    if (
      !refresh &&
      cached !== null &&
      cached.baseUrl === baseUrl.href &&
      cached.token === token &&
      now - cached.at < Duration.toMillis(PROBE_CACHE)
    ) {
      return cached.reachability;
    }
    const result = yield* runProbe(baseUrl, token);
    // The probe may have ended the session, so the cache keys on the token after it.
    yield* Ref.set(probe, {
      at: now,
      baseUrl: baseUrl.href,
      token: yield* currentToken,
      reachability: result,
    });
    return result;
  });

  const status = Effect.fn("CodeitorisConnection.status")(function* (
    statusOptions: { readonly refresh?: boolean } = {},
  ) {
    const signIn = yield* Ref.get(attempt);
    const baseUrl = yield* currentBackend;
    if (baseUrl === null) {
      return {
        backendUrl: null,
        account: { state: "no-backend" },
        reachability: null,
        signIn,
      } satisfies CodeitorisStatus;
    }
    const reachability = yield* reachabilityOf(
      baseUrl,
      yield* currentToken,
      statusOptions.refresh === true,
    );
    const token = yield* currentToken;
    const account: AccountState =
      token === null
        ? { state: "signed-out", endedReason: yield* Ref.get(endedReason) }
        : { state: "signed-in", session: yield* Ref.get(lastSession) };
    return {
      backendUrl: baseUrl.href.replace(/\/+$/, ""),
      account,
      reachability,
      // A probe can end the attempt's session race; read the attempt last.
      signIn: yield* Ref.get(attempt),
    } satisfies CodeitorisStatus;
  });

  const stopAttempt = Effect.gen(function* () {
    const running = yield* Ref.getAndSet(attemptFiber, null);
    if (running === null) return;
    yield* Fiber.interrupt(running.fiber);
    yield* Scope.close(running.listenerScope, Exit.void);
  });

  const signOutLocked = Effect.gen(function* () {
    yield* stopAttempt;
    yield* Ref.set(attempt, IDLE);
    const baseUrl = yield* currentBackend;
    const token = yield* currentToken;
    if (baseUrl !== null && token !== null) {
      // This machine forgets the session either way; the backend hears about it when it answers.
      if (!(yield* revoke({ backendUrl: baseUrl.href, token }))) {
        yield* queueRevoke(baseUrl.href, token);
      }
    }
    yield* clearSession;
    yield* Ref.set(endedReason, null);
  });

  /**
   * Trades the code for a session and stores it. Cancel and sign-out wait for this to finish, so a
   * session the backend issued is never left without this machine knowing its token.
   */
  const redeem = (
    baseUrl: URL,
    request: Parameters<BackendClient["signIn"]>[0],
  ): Effect.Effect<CallbackOutcome> =>
    Effect.uninterruptible(
      Effect.gen(function* () {
        const issued = yield* Effect.result(clientFor(baseUrl).signIn(request));
        if (issued._tag === "Failure") {
          const failed = signInFailure(issued.failure);
          yield* Ref.set(attempt, failed);
          return {
            signedIn: false,
            message: failed.phase === "failed" ? failed.message : "Sign in again.",
          };
        }
        const { token, session } = issued.success;
        const stored = yield* Effect.result(store.writeToken(token));
        if (stored._tag === "Failure") {
          if (!(yield* revoke({ backendUrl: baseUrl.href, token }))) {
            yield* queueRevoke(baseUrl.href, token);
          }
          const message = `${stored.failure.message} Sign in again.`;
          yield* Ref.set(attempt, failedAttempt("backend-error", message));
          return { signedIn: false, message };
        }
        yield* writeMcpServer(codeitorisMcpServer(baseUrl, token));
        yield* Ref.set(lastSession, session);
        yield* Ref.set(endedReason, null);
        yield* Ref.set(probe, null);
        yield* Ref.set(attempt, IDLE);
        return {
          signedIn: true,
          message: `Signed in as ${session.member.displayName}. You can close this tab and go back to Codeitoris.`,
        };
      }),
    );

  const exchange = Effect.fn("CodeitorisConnection.exchange")(function* (
    baseUrl: URL,
    listener: LoopbackListener,
    verifier: string,
  ) {
    const callback = yield* listener.callback.pipe(
      Effect.timeoutOption(options.callbackTimeout ?? DEFAULT_CALLBACK_TIMEOUT),
    );
    if (callback._tag === "None") {
      yield* Ref.set(
        attempt,
        failedAttempt(
          "browser-timeout",
          "The browser did not come back with a sign-in. If you closed the tab or it is still waiting, sign in again.",
        ),
      );
      return;
    }
    if (callback.value._tag === "Refused") {
      const message = deniedMessage(callback.value.error, callback.value.description);
      yield* Ref.set(attempt, failedAttempt("denied", message));
      yield* listener.finish({ signedIn: false, message });
      return;
    }
    yield* Ref.set(attempt, { phase: "exchanging" });
    const outcome = yield* redeem(baseUrl, {
      code: callback.value.code,
      codeVerifier: verifier,
      redirectUri: listener.redirectUri,
      deviceLabel,
    });
    yield* listener.finish(outcome);
  });

  /** Stands in for the loopback listener while the desktop app listens on the person's machine. */
  const relayedListener = Effect.fn("CodeitorisConnection.relayedListener")(function* (
    returnTo: SignInReturnTo,
  ): Effect.fn.Return<LoopbackListener, never, Scope.Scope> {
    const waiting: RelayedAttempt = {
      state: returnTo.state,
      callback: yield* Deferred.make<CallbackResult>(),
      outcome: yield* Deferred.make<CallbackOutcome>(),
    };
    yield* Ref.set(relayed, waiting);
    yield* Effect.addFinalizer(() =>
      Ref.update(relayed, (open) => (open === waiting ? null : open)),
    );
    return {
      redirectUri: returnTo.redirectUri,
      callback: Deferred.await(waiting.callback),
      finish: (shown) => Deferred.succeed(waiting.outcome, shown).pipe(Effect.asVoid),
    };
  });

  const beginAttempt = Effect.fn("CodeitorisConnection.beginAttempt")(function* <E>(
    baseUrl: URL,
    config: SignInConfig,
    state: string,
    openListener: Effect.Effect<LoopbackListener, E, Scope.Scope>,
  ) {
    const pkce = yield* Effect.promise(createPkcePair);
    const listenerScope = yield* Scope.make("sequential");
    const listener = yield* openListener.pipe(
      Effect.provideService(Scope.Scope, listenerScope),
      Effect.onError(() => Scope.close(listenerScope, Exit.void)),
    );
    const authorizeUrl = buildAuthorizeUrl(config, {
      redirectUri: listener.redirectUri,
      state,
      challenge: pkce.challenge,
    }).href;
    const expiresAt = DateTime.formatIso(
      DateTime.addDuration(
        yield* DateTime.now,
        Duration.fromInputUnsafe(options.callbackTimeout ?? DEFAULT_CALLBACK_TIMEOUT),
      ),
    );
    yield* Ref.set(attempt, { phase: "waiting", authorizeUrl, expiresAt });
    const id = yield* Ref.updateAndGet(attemptIds, (last) => last + 1);
    const fiber = yield* exchange(baseUrl, listener, pkce.verifier).pipe(
      Effect.ensuring(Scope.close(listenerScope, Exit.void)),
      Effect.ensuring(Ref.update(attemptFiber, (running) => (running?.id === id ? null : running))),
      Effect.forkIn(serviceScope),
    );
    yield* Ref.set(attemptFiber, { id, fiber, listenerScope });
  });

  /** The backend's sign-in settings, or the failed attempt that says why they are unusable. */
  const prepareSignIn = Effect.gen(function* () {
    const baseUrl = yield* currentBackend;
    if (baseUrl === null) {
      return yield* new CodeitorisRequestError({
        status: 409,
        code: "codeitoris.no-backend",
        detail: "Set the Conditoris backend address before signing in.",
      });
    }
    const failed = (attempt: SignInAttempt): PreparedSignIn => ({ _tag: "Failed", attempt });
    const config = yield* Effect.result(clientFor(baseUrl).signInConfig());
    if (config._tag === "Failure") {
      const error = config.failure;
      // The backend answers 401 for any path it does not know, so an older one looks like this.
      const unsupported = isBackendProblem(error) && (error.status === 401 || error.status === 404);
      return failed(
        unsupported
          ? failedAttempt(
              "sign-in-unsupported",
              `The backend at ${baseUrl.href.replace(/\/+$/, "")} does not offer browser sign-in (GET /v1/auth/sign-in). Check the address, or update the backend.`,
            )
          : signInFailure(error),
      );
    }
    if (!isUsableAuthorizationEndpoint(config.success.authorizeUrl)) {
      return failed(
        failedAttempt(
          "backend-error",
          "The backend's sign-in address is not https, so Codeitoris will not open it.",
        ),
      );
    }
    const redirect = loopbackRedirect(config.success.redirectUri);
    if (redirect === null) {
      return failed(
        failedAttempt(
          "backend-error",
          "The backend's sign-in return address is not on this machine, so Codeitoris will not use it.",
        ),
      );
    }
    return { _tag: "Ready", baseUrl, config: config.success, redirect } satisfies PreparedSignIn;
  });

  const signInReturnAddress = lock.withPermits(1)(
    Effect.gen(function* () {
      const prepared = yield* prepareSignIn;
      if (prepared._tag === "Ready") return prepared.config.redirectUri;
      yield* Ref.set(attempt, prepared.attempt);
      return yield* new CodeitorisRequestError({
        status: 409,
        code: "codeitoris.sign-in-failed",
        detail: prepared.attempt.phase === "failed" ? prepared.attempt.message : "Sign in again.",
      });
    }),
  );

  const startSignIn = (returnTo?: SignInReturnTo) =>
    lock
      .withPermits(1)(
        Effect.gen(function* () {
          const current = yield* Ref.get(attempt);
          // A second click while the browser is open keeps the first attempt. The desktop app
          // opens a new listener for each click, so its attempt replaces the open one.
          if (current.phase === "waiting" || current.phase === "exchanging") {
            if (returnTo === undefined) return;
            yield* stopAttempt;
          }
          // A second sign-in would leave the first session open on the backend with no token here.
          if ((yield* currentToken) !== null) {
            return yield* new CodeitorisRequestError({
              status: 409,
              code: "codeitoris.signed-in",
              detail: "This machine is already signed in. Sign out first to switch accounts.",
            });
          }
          const prepared = yield* prepareSignIn;
          if (prepared._tag === "Failed") {
            yield* Ref.set(attempt, prepared.attempt);
            return;
          }
          const { baseUrl, config, redirect } = prepared;
          if (returnTo !== undefined) {
            if (
              !isReturnAddressFor(redirect, returnTo.redirectUri) ||
              !isSignInState(returnTo.state)
            ) {
              yield* Ref.set(attempt, IDLE);
              return yield* new CodeitorisRequestError({
                status: 422,
                code: "codeitoris.bad-return-address",
                detail:
                  "The desktop app is not listening where the backend's sign-in returns. Sign in again.",
              });
            }
            yield* beginAttempt(baseUrl, config, returnTo.state, relayedListener(returnTo));
            return;
          }
          const state = randomToken(16);
          yield* beginAttempt(
            baseUrl,
            config,
            state,
            openLoopbackListener(state, {
              ...redirect,
              port: options.loopbackPort ?? redirect.port,
            }),
          ).pipe(
            Effect.catchTags({
              LoopbackUnavailable: (error) =>
                Ref.set(attempt, failedAttempt("port-unavailable", `${error.message} Try again.`)),
            }),
          );
        }),
      )
      .pipe(Effect.andThen(status()));

  const returnSignIn = Effect.fn("CodeitorisConnection.returnSignIn")(function* (
    handoff: SignInReturn,
  ) {
    const waiting = yield* Ref.get(relayed);
    // Only the first handoff for the open attempt counts; anything else is stale or not ours.
    if (
      waiting === null ||
      waiting.state !== handoff.state ||
      !(yield* Deferred.succeed(waiting.callback, handoff.result))
    ) {
      return yield* new CodeitorisRequestError({
        status: 409,
        code: "codeitoris.sign-in-not-waiting",
        detail: "Codeitoris is not waiting for this sign-in any more. Sign in again.",
      });
    }
    const shown = yield* Deferred.await(waiting.outcome).pipe(Effect.timeoutOption(OUTCOME_WAIT));
    return Option.getOrElse(shown, () => STILL_FINISHING);
  });

  const cancelSignIn = lock
    .withPermits(1)(Effect.andThen(stopAttempt, Ref.set(attempt, IDLE)))
    .pipe(Effect.andThen(status()));

  const signOut = lock.withPermits(1)(signOutLocked).pipe(Effect.andThen(status()));

  const setBackendUrl = (raw: string | null) =>
    lock
      .withPermits(1)(
        Effect.gen(function* () {
          const next = raw === null || raw.trim() === "" ? null : parseBackendUrl(raw);
          if (isBackendUrlError(next)) {
            return yield* new CodeitorisRequestError({
              status: 422,
              code: `codeitoris.backend-url.${next.reason}`,
              detail: next.message,
            });
          }
          const current = yield* currentBackend;
          if (current?.href === next?.href) return;
          // A session belongs to one backend, so a new address starts signed out.
          yield* signOutLocked;
          yield* store.writeBackendUrl(next === null ? null : next.href.replace(/\/+$/, "")).pipe(
            Effect.mapError(
              (error) =>
                new CodeitorisRequestError({
                  status: 500,
                  code: "codeitoris.settings-unwritable",
                  detail: error.message,
                }),
            ),
          );
          yield* Ref.set(lastReachableAt, null);
        }),
      )
      .pipe(Effect.andThen(status({ refresh: true })));

  const activeSession = Effect.gen(function* () {
    const baseUrl = yield* currentBackend;
    const token = yield* currentToken;
    if (baseUrl === null || token === null) return null;
    return { baseUrl, token, client: clientFor(baseUrl, token) } satisfies ActiveSession;
  });
  const threadTaskLock = yield* Semaphore.make(1);
  const rememberTask = (thread: string, taskId: string) =>
    threadTaskLock
      .withPermits(1)(
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          const entries = yield* store.readThreadTasks;
          yield* store.writeThreadTasks(rememberThreadTask(entries, thread, taskId, now));
        }),
      )
      .pipe(
        Effect.mapError(
          (error) =>
            new CodeitorisRequestError({
              status: 500,
              code: "codeitoris.settings-unwritable",
              detail: error.message,
            }),
        ),
      );
  // A file it can't read only costs the join; the session still opens on a task of its own.
  const takeTask = (thread: string | null) =>
    thread === null
      ? Effect.succeed(null)
      : threadTaskLock
          .withPermits(1)(
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis;
              const taken = takeThreadTask(yield* store.readThreadTasks, thread, now);
              if (taken.taskId !== null) yield* store.writeThreadTasks(taken.entries);
              return taken.taskId;
            }),
          )
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Codeitoris couldn't read the task a new thread joins.", {
                detail: error.message,
              }).pipe(Effect.as(null)),
            ),
          );

  const openSessionContext =
    yield* Effect.context<Effect.Services<ReturnType<typeof openBackendSession>>>();
  registerCodeitorisSession(activeSession, ({ baseUrl, token }, place) =>
    takeTask(place.thread).pipe(
      Effect.flatMap((taskId) =>
        openBackendSession(
          { baseUrl, token, ...(options.fetch === undefined ? {} : { fetch: options.fetch }) },
          place,
          taskId,
        ),
      ),
      Effect.provide(openSessionContext),
    ),
  );

  yield* Effect.addFinalizer(() => stopAttempt);
  yield* retryPendingRevokesInBackground;

  return CodeitorisConnection.of({
    status,
    setBackendUrl,
    signInReturnAddress,
    startSignIn,
    returnSignIn,
    cancelSignIn,
    signOut,
    activeSession,
    endSession,
    rememberThreadTask: rememberTask,
  });
});

export const layer = (options?: ConnectionOptions) =>
  Layer.effect(CodeitorisConnection, make(options));
