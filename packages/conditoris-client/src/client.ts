import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  type BackendError,
  BackendResponseInvalid,
  BackendUnreachable,
  problemFromBody,
} from "./problem.ts";
import { SkillSyncView } from "./memory.ts";
import { IssuedSession, SessionView, SignInConfig, type SignInRequest } from "./schemas.ts";

export interface BackendClientOptions {
  /** A URL from `parseBackendUrl`. */
  readonly baseUrl: URL;
  /** The backend session token. Routes other than health and sign-in need it. */
  readonly token?: string | undefined;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

/**
 * `path` joined onto the backend address, keeping any path prefix the address has. A query in
 * `path` becomes the URL's query.
 */
export function backendEndpoint(baseUrl: URL, path: string): URL {
  const url = new URL(baseUrl.href);
  const [pathname = "", search] = path.split("?", 2);
  url.pathname = `${url.pathname.replace(/\/+$/, "")}${pathname}`;
  if (search !== undefined) url.search = search;
  return url;
}

/**
 * The backend path for a proxied request, or null when it would leave `/v1/`. URLs resolve dot
 * segments, encoded or not, so a path that changes when resolved is refused rather than followed.
 */
export function proxiedBackendPath(path: string): string | null {
  const resolved = new URL(path, "http://proxy.invalid").pathname;
  return resolved === path && path.startsWith("/v1/") ? path : null;
}

const displayUrl = (baseUrl: URL) => baseUrl.href.replace(/\/+$/, "");

const isTimeout = (cause: unknown) =>
  cause instanceof DOMException && (cause.name === "TimeoutError" || cause.name === "AbortError");

/** One request to the backend, failing only when nothing answered. Keeps a caller's `accept`. */
export function sendToBackend(
  options: BackendClientOptions,
  path: string,
  init: RequestInit = {},
): Effect.Effect<Response, BackendUnreachable> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const url = backendEndpoint(options.baseUrl, path);
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json, application/problem+json");
  if (options.token !== undefined) headers.set("authorization", `Bearer ${options.token}`);
  return Effect.tryPromise({
    try: (signal) =>
      fetchImpl(url, {
        ...init,
        headers,
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        ]),
      }),
    catch: (cause) =>
      new BackendUnreachable({
        url: displayUrl(options.baseUrl),
        reason: isTimeout(cause) ? "timeout" : "network",
      }),
  });
}

const readJson = (response: Response): Effect.Effect<unknown> =>
  Effect.promise(() => response.json().catch(() => undefined));

/** The error a failed response stands for: its problem document, or why there is none. */
export function failureOf(
  options: BackendClientOptions,
  response: Response,
  body: unknown,
): BackendError {
  const problem = problemFromBody(body);
  if (problem !== undefined) return problem;
  const url = displayUrl(options.baseUrl);
  if (GATEWAY_STATUSES.has(response.status)) {
    return new BackendUnreachable({ url, reason: "gateway", status: response.status });
  }
  return new BackendResponseInvalid({
    url,
    status: response.status,
    detail: "the error has no problem document.",
  });
}

const call = Effect.fn("BackendClient.call")(function* <S extends Schema.Top>(
  options: BackendClientOptions,
  path: string,
  schema: S,
  init?: RequestInit,
) {
  const response = yield* sendToBackend(options, path, init);
  const body = yield* readJson(response);
  if (!response.ok) return yield* failureOf(options, response, body);
  return yield* Schema.decodeUnknownEffect(schema)(body).pipe(
    Effect.mapError(
      (issue) =>
        new BackendResponseInvalid({
          url: displayUrl(options.baseUrl),
          status: response.status,
          detail: issue.message,
        }),
    ),
  );
});

const callEmpty = Effect.fn("BackendClient.callEmpty")(function* (
  options: BackendClientOptions,
  path: string,
  init?: RequestInit,
) {
  const response = yield* sendToBackend(options, path, init);
  if (response.ok) return;
  const body = yield* readJson(response);
  return yield* failureOf(options, response, body);
});

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const SessionList = Schema.Array(SessionView);
const SkillSyncList = Schema.Array(SkillSyncView);

export type BackendClient = ReturnType<typeof makeBackendClient>;

export function makeBackendClient(options: BackendClientOptions) {
  return {
    /** Answers without a session. */
    health: () => callEmpty(options, "/health/ready"),
    /** Answers without a session. */
    signInConfig: () => call(options, "/v1/auth/sign-in", SignInConfig),
    /** Answers without a session: the code is the credential. */
    signIn: (request: SignInRequest) =>
      call(options, "/v1/auth/sessions", IssuedSession, json("POST", request)),
    currentSession: () => call(options, "/v1/auth/sessions/current", SessionView),
    sessions: () => call(options, "/v1/auth/sessions", SessionList),
    signOut: () => callEmpty(options, "/v1/auth/sessions/current", { method: "DELETE" }),
    revokeSession: (id: string) =>
      callEmpty(options, `/v1/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Sign-ins on other machines since this one last marked them seen. */
    notices: () => call(options, "/v1/auth/sessions/notices", SessionList),
    markNoticesSeen: (through: string) =>
      callEmpty(options, "/v1/auth/sessions/notices/seen", json("POST", { through })),
    /** Every skill that reaches this member's sessions, as the files to keep on disk. */
    skillSync: () => call(options, "/v1/skills/sync", SkillSyncList),
  };
}
