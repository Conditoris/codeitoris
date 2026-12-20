import { backendEndpoint, failureOf, proxiedBackendPath } from "@conditoris/client/client";
import {
  CallbackOutcome,
  CodeitorisStatus,
  LOCAL_API_PREFIX,
  LOCAL_PROXY_PREFIX,
  ServerProjectsRoot,
  SetBackendRequest,
  SignInReturn,
  SignInReturnAddress,
  StartSignInRequest,
  SessionOpenRequest,
  ThreadTaskRequest,
} from "@conditoris/client/localApi";
import {
  CodeIntelRequest,
  CodeIntelSettings,
  MAX_IDLE_MINUTES,
  MAX_LANGUAGE_SERVERS,
} from "@conditoris/client/codeIntel";
import { CacheRequest, PlaceRequest } from "@conditoris/client/corrections";
import {
  RemoveReviewCheckoutRequest,
  ReviewCheckoutFile,
  ReviewCheckoutRequest,
  ReviewCheckoutView,
} from "@conditoris/client/reviewCheckout";
import { type BackendError, isBackendProblem, isSessionEnded } from "@conditoris/client/problem";
import {
  type AuthEnvironmentScope,
  AuthFilesystemReadScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
} from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import {
  failEnvironmentAuthInvalid,
  failEnvironmentInternal,
  failEnvironmentScopeRequired,
} from "../auth/http.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { git, registerBackendSession } from "./backendSessionOpen.ts";
import { type CodeIntel, CodeIntelService } from "./codeIntel/codeIntel.ts";
import { CodeitorisConnection, CodeitorisRequestError } from "./CodeitorisConnection.ts";
import { makeFolderRepos } from "./folderRepos.ts";
import { makeServerProjectsRoot, makeWorktreesRoot } from "./serverProjectsRoot.ts";
import {
  makeReviewCheckoutLocks,
  prepareReviewCheckout,
  removeReviewCheckout,
  ReviewCheckoutProblem,
  reviewFileAt,
} from "./reviewCheckout.ts";
import { makeLocalRepos, skillDisk, userSkillsFolder } from "./skillDisk.ts";
import { placeFile, type ReviewCache, ReviewCacheService } from "./reviewOriginals.ts";
import { cachedBranchRange, isInsideAny, worktreeView } from "./worktreeChanges.ts";
import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { makeIsManagedWorktreePath } from "../worktreesDirectory.ts";

export const NO_STORE = { "cache-control": "no-store" };
const PROBLEM_JSON = "application/problem+json";
const MAX_BODY_BYTES = 1024 * 1024;
// A draft of 200 corrections with notes and mockup code, or their originals with context.
const REVIEW_BODY = ByteSize.mebibytes(8);
// The desktop renderer is cross-origin, and the server's CORS policy allows only GET and POST.
const PROXIED_METHODS: ReadonlySet<string> = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const encodeStatus = Schema.encodeEffect(CodeitorisStatus);

export const problem = (status: number, code: string, detail: string, title = "Codeitoris") =>
  HttpServerResponse.jsonUnsafe(
    { title, status, code, detail },
    { status, contentType: PROBLEM_JSON, headers: NO_STORE },
  );

const requestProblem = (error: CodeitorisRequestError) =>
  problem(error.status, error.code, error.detail);

const statusResponse = (status: CodeitorisStatus) =>
  encodeStatus(status).pipe(
    Effect.map((body) => HttpServerResponse.jsonUnsafe(body, { headers: NO_STORE })),
    Effect.orDie,
  );

export const searchParams = (request: HttpServerRequest.HttpServerRequest) =>
  new URLSearchParams(request.url.split("?", 2)[1] ?? "");

/** The request body, or null when it is over the limit, checked again for chunked bodies. */
const readBody = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (Number(request.headers["content-length"] ?? "0") > MAX_BODY_BYTES) return null;
  return yield* request.arrayBuffer.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_BODY_BYTES)),
    Effect.orElseSucceed(() => null),
  );
});

const mediaTypeOf = (contentType: string | null | undefined) =>
  contentType?.split(";", 1)[0]!.trim().toLowerCase() ?? "";

const isEventStream = (contentType: string | null | undefined) =>
  mediaTypeOf(contentType) === "text/event-stream";

// Responses render on the app's own origin, so only data the web app reads passes through.
function isPassableContentType(contentType: string | null): boolean {
  const mediaType = mediaTypeOf(contentType);
  return (
    mediaType === "application/json" || mediaType.endsWith("+json") || isEventStream(contentType)
  );
}

/**
 * Upstream's header and cookie auth, not the media variant: these routes change state or read the
 * session's data, so a `wsTicket` in the query string must not open them.
 */
const authenticateRequest = Effect.fnUntraced(function* (requiredScope: AuthEnvironmentScope) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const environmentAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* environmentAuth.authenticateHttpRequest(request).pipe(
    Effect.catchIf(EnvironmentAuth.isServerAuthCredentialError, (error) =>
      failEnvironmentAuthInvalid(
        EnvironmentAuth.serverAuthCredentialReason(error),
        EnvironmentAuth.serverAuthDpopFailureReason(error),
      ),
    ),
    Effect.catchIf(EnvironmentAuth.isServerAuthInternalError, (error) =>
      failEnvironmentInternal("internal_error", error),
    ),
  );
  if (!session.scopes.includes(requiredScope)) {
    return yield* failEnvironmentScopeRequired(requiredScope);
  }
  return session;
});

export const route = (
  method: "GET" | "POST",
  path: string,
  scope: AuthEnvironmentScope,
  handler: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    CodeitorisRequestError,
    CodeitorisConnection | HttpServerRequest.HttpServerRequest
  >,
) =>
  HttpRouter.add(
    method,
    `${LOCAL_API_PREFIX}${path}`,
    authenticateRequest(scope).pipe(
      Effect.andThen(handler),
      Effect.catchTags({
        CodeitorisRequestError: (error) => Effect.succeed(requestProblem(error)),
      }),
    ),
  );

const statusRoute = route(
  "GET",
  "/status",
  AuthOrchestrationReadScope,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const connection = yield* CodeitorisConnection;
    const refresh = searchParams(request).get("refresh") === "1";
    return yield* statusResponse(yield* connection.status({ refresh }));
  }),
);

/** The request's JSON body decoded with `schema`, or None when it is missing or does not match. */
const jsonBody = Effect.fn("Codeitoris.jsonBody")(function* <A, I>(
  schema: Schema.Codec<A, I>,
  whenEmpty?: A,
  maxBody = ByteSize.kibibytes(16),
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const text = yield* request.text.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, maxBody),
    Effect.option,
  );
  if (Option.isNone(text)) return Option.none<A>();
  if (text.value.trim() === "" && whenEmpty !== undefined) return Option.some(whenEmpty);
  return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(text.value).pipe(Effect.option);
});

export const json = <A, I>(schema: Schema.Codec<A, I>, value: A) =>
  Schema.encodeEffect(schema)(value).pipe(
    Effect.map((body) => HttpServerResponse.jsonUnsafe(body, { headers: NO_STORE })),
    Effect.orDie,
  );

const setBackendRoute = route(
  "POST",
  "/backend",
  AuthSettingsWriteScope,
  Effect.gen(function* () {
    const body = yield* jsonBody(SetBackendRequest);
    if (body._tag === "None") {
      return problem(
        400,
        "codeitoris.bad-request",
        'Send {"url": "https://..."} or {"url": null}.',
      );
    }
    const connection = yield* CodeitorisConnection;
    return yield* statusResponse(yield* connection.setBackendUrl(body.value.url));
  }),
);

const action = (
  path: string,
  run: (
    connection: CodeitorisConnection["Service"],
  ) => Effect.Effect<CodeitorisStatus, CodeitorisRequestError>,
) =>
  route(
    "POST",
    path,
    AuthSettingsWriteScope,
    Effect.flatMap(CodeitorisConnection, (connection) =>
      Effect.flatMap(run(connection), statusResponse),
    ),
  );

const signInRoute = route(
  "POST",
  "/sign-in",
  AuthSettingsWriteScope,
  Effect.gen(function* () {
    const body = yield* jsonBody(StartSignInRequest, {});
    if (body._tag === "None") {
      return problem(
        400,
        "codeitoris.bad-request",
        'Send no body, or {"returnTo": {"redirectUri": "...", "state": "..."}}.',
      );
    }
    const connection = yield* CodeitorisConnection;
    return yield* statusResponse(yield* connection.startSignIn(body.value.returnTo));
  }),
);

const signInReturnAddressRoute = route(
  "GET",
  "/sign-in/return-address",
  AuthSettingsWriteScope,
  Effect.gen(function* () {
    const connection = yield* CodeitorisConnection;
    return yield* json(SignInReturnAddress, {
      redirectUri: yield* connection.signInReturnAddress,
    });
  }),
);

const signInReturnRoute = route(
  "POST",
  "/sign-in/return",
  AuthSettingsWriteScope,
  Effect.gen(function* () {
    const body = yield* jsonBody(SignInReturn);
    if (body._tag === "None") {
      return problem(400, "codeitoris.bad-request", 'Send {"state": "...", "result": {...}}.');
    }
    const connection = yield* CodeitorisConnection;
    return yield* json(CallbackOutcome, yield* connection.returnSignIn(body.value));
  }),
);
const cancelSignInRoute = action("/sign-in/cancel", (connection) => connection.cancelSignIn);
const signOutRoute = action("/sign-out", (connection) => connection.signOut);

const RESPONSE_HEADERS_KEPT: ReadonlySet<string> = new Set([
  "content-type",
  "retry-after",
  "x-request-id",
]);

/**
 * `/api/conditoris/v1/*` to the backend's `/v1/*` as this machine's session. Browser code never
 * sees the token. POST with `?method=` stands in for the methods the server's CORS policy refuses.
 */
const proxyRoute = HttpRouter.add(
  "*",
  `${LOCAL_PROXY_PREFIX}/*`,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const params = searchParams(request);
    const override = params.get("method")?.toUpperCase();
    const method = request.method === "POST" && override !== undefined ? override : request.method;
    if (!PROXIED_METHODS.has(method)) {
      return problem(405, "codeitoris.method-not-allowed", `The proxy does not forward ${method}.`);
    }
    yield* authenticateRequest(
      method === "GET" ? AuthOrchestrationReadScope : AuthOrchestrationOperateScope,
    );

    const connection = yield* CodeitorisConnection;
    const active = yield* connection.activeSession;
    if (active === null) {
      return problem(
        401,
        "codeitoris.signed-out",
        "This environment is not signed in to a Conditoris backend. Sign in from the Codeitoris page.",
      );
    }

    params.delete("method");
    const path = proxiedBackendPath(request.url.split("?", 1)[0]!.slice(LOCAL_API_PREFIX.length));
    if (path === null) {
      return problem(400, "codeitoris.bad-path", "The proxy only forwards paths under /v1/.");
    }
    const query = params.size > 0 ? `?${params.toString()}` : "";
    const body = method === "GET" ? null : yield* readBody;
    if (method !== "GET" && body === null) {
      return problem(
        413,
        "codeitoris.body-too-large",
        `The proxy forwards bodies up to ${MAX_BODY_BYTES / 1024 / 1024} MiB.`,
      );
    }
    const contentType = request.headers["content-type"];
    const accept = request.headers.accept ?? "application/json";

    const response = yield* Effect.tryPromise({
      try: (signal) =>
        (globalThis.fetch as typeof fetch)(
          `${backendEndpoint(active.baseUrl, path).href}${query}`,
          {
            method,
            headers: {
              authorization: `Bearer ${active.token}`,
              accept,
              // A compressed event stream reaches the reader only as fast as the encoder flushes.
              ...(isEventStream(accept) ? { "accept-encoding": "identity" } : {}),
              ...(contentType === undefined ? {} : { "content-type": contentType }),
            },
            ...(body === null ? {} : { body }),
            signal,
          },
        ),
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null));
    if (response === null) {
      return problem(
        502,
        "codeitoris.backend-unreachable",
        `Can't reach the Conditoris backend at ${active.baseUrl.href.replace(/\/+$/, "")}.`,
      );
    }

    if (response.status === 401) {
      const json: unknown = yield* Effect.promise(() => response.json().catch(() => undefined));
      const failure = failureOf({ baseUrl: active.baseUrl }, response, json);
      if (isSessionEnded(failure)) yield* connection.endSession(failure.message, active.token);
      return HttpServerResponse.jsonUnsafe(json ?? { title: "Unauthorized", status: 401 }, {
        status: 401,
        contentType: PROBLEM_JSON,
        headers: NO_STORE,
      });
    }

    const headers: Record<string, string> = {
      ...NO_STORE,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
    };
    for (const [name, value] of response.headers) {
      if (RESPONSE_HEADERS_KEPT.has(name)) headers[name] = value;
    }
    if (isEventStream(headers["content-type"])) {
      // no-transform keeps the compression middleware from buffering the stream.
      headers["cache-control"] = "no-store, no-transform";
      headers["x-accel-buffering"] = "no";
    }
    if (response.body !== null && !isPassableContentType(response.headers.get("content-type"))) {
      yield* Effect.promise(() => response.body!.cancel().catch(() => undefined));
      return problem(
        502,
        "codeitoris.unexpected-response",
        "The Conditoris backend answered with something other than JSON or an event stream.",
      );
    }
    if (response.body === null) {
      return HttpServerResponse.empty({ status: response.status, headers });
    }
    // Streamed, so server-sent events from the backend pass through as they arrive.
    return HttpServerResponse.stream(
      Stream.fromReadableStream({ evaluate: () => response.body!, onError: (cause) => cause }),
      {
        status: response.status,
        headers,
        ...(headers["content-type"] ? { contentType: headers["content-type"] } : {}),
      },
    );
  }),
);

const backendFailure = (error: BackendError) =>
  new CodeitorisRequestError(
    isBackendProblem(error)
      ? { status: error.status, code: error.code, detail: error.message }
      : { status: 502, code: "codeitoris.backend-unreachable", detail: error.message },
  );

const projectFolders = (projects: Option.Option<ProjectService.ProjectService["Service"]>) =>
  Option.match(projects, {
    onNone: () => Effect.succeed<ReadonlyArray<string>>([]),
    onSome: (service) =>
      service.listPage({ cursor: 0, limit: 200 }).pipe(
        Effect.map((page) => page.projects.map((project) => project.workspaceRoot)),
        Effect.orElseSucceed((): ReadonlyArray<string> => []),
      ),
  });

/** Which skills that reach this member's sessions are on this machine's disk, and where. */
type LocalRepos = ReturnType<typeof makeLocalRepos>;

const skillDiskRoute = (
  localRepos: LocalRepos,
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
) =>
  route(
    "GET",
    "/skills/disk",
    AuthOrchestrationReadScope,
    Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      const active = yield* connection.activeSession;
      if (active === null) {
        return problem(
          401,
          "codeitoris.signed-out",
          "This environment is not signed in to a Conditoris backend. Sign in from the Codeitoris page.",
        );
      }
      const skills = yield* active.client.skillSync().pipe(Effect.mapError(backendFailure));
      const disk = yield* Effect.gen(function* () {
        const repos = yield* localRepos(yield* projectFolders(projects));
        return yield* skillDisk(skills, yield* userSkillsFolder, repos);
      }).pipe(Effect.provide(diskContext));
      return HttpServerResponse.jsonUnsafe(disk, { headers: NO_STORE });
    }),
  );

/** Every project folder and tracked folder on this machine. */
const allProjectFolders = (projects: Option.Option<ProjectService.ProjectService["Service"]>) =>
  Option.match(projects, {
    onNone: () => Effect.succeed<ReadonlyArray<string>>([]),
    onSome: (service) =>
      service.listPage({ cursor: 0, limit: 200 }).pipe(
        Effect.map((page) =>
          page.projects.flatMap((project) => [
            project.workspaceRoot,
            ...(project.trackedFolders ?? []).map((folder) => folder.path),
          ]),
        ),
        Effect.orElseSucceed((): ReadonlyArray<string> => []),
      ),
  });

/**
 * Which GitHub repository each local folder holds, so the Tickets page can find a ticket's
 * repositories by `owner/name`. It reads only folders this machine's projects already name.
 */
const folderReposRoute = (
  folderRepos: ReturnType<typeof makeFolderRepos>,
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
) =>
  route(
    "GET",
    "/repos",
    AuthOrchestrationReadScope,
    Effect.gen(function* () {
      const found = yield* folderRepos(yield* allProjectFolders(projects)).pipe(
        Effect.provide(diskContext),
      );
      return HttpServerResponse.jsonUnsafe(found, { headers: NO_STORE });
    }),
  );

const serverProjectsRootRoute = (root: Effect.Effect<string | null>) =>
  route(
    "GET",
    "/server-projects/root",
    AuthOrchestrationReadScope,
    Effect.flatMap(root, (value) => json(ServerProjectsRoot, { root: value })),
  );

/** Puts a new thread's session on a task when it opens. See `threadTasks.ts`. */
const threadTaskRoute = (connection: CodeitorisConnection["Service"]) =>
  route(
    "POST",
    "/thread-task",
    AuthOrchestrationOperateScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(ThreadTaskRequest);
      if (body._tag === "None" || body.value.thread === "" || body.value.taskId === "") {
        return problem(400, "codeitoris.bad-request", "Send the thread and the task it joins.");
      }
      yield* connection.rememberThreadTask(body.value.thread, body.value.taskId);
      return HttpServerResponse.empty({ status: 204 });
    }),
  );

type RegisterServices = Effect.Services<ReturnType<typeof registerBackendSession>>;

/**
 * Registers a thread's session with the backend on request, for a thread whose agent started
 * before this machine signed in. The IDE needs the session to take corrections.
 */
const sessionOpenRoute = (
  registerContext: Context.Context<RegisterServices>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) =>
  route(
    "POST",
    "/session-open",
    AuthOrchestrationOperateScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(SessionOpenRequest);
      if (body._tag === "None" || body.value.thread === "" || body.value.folder === "") {
        return problem(400, "codeitoris.bad-request", "Send the thread and its folder.");
      }
      const { thread, folder } = body.value;
      const path = yield* Path.Path.pipe(Effect.provide(registerContext));
      if (!(yield* isKnownFolder(folder, path, projects, isManagedWorktreePath))) {
        return unknownFolder();
      }
      const connection = yield* CodeitorisConnection;
      const active = yield* connection.activeSession;
      if (active === null) {
        return problem(
          401,
          "codeitoris.signed-out",
          "This environment is not signed in to a Conditoris backend. Sign in from the Codeitoris page.",
        );
      }
      const failure = yield* registerBackendSession(
        { baseUrl: active.baseUrl, token: active.token },
        { workingDirectory: folder, thread },
      ).pipe(Effect.provide(registerContext));
      if (failure !== null) return problem(502, "codeitoris.session-open-failed", failure);
      return HttpServerResponse.empty({ status: 204 });
    }),
  );

/** A folder that one of this machine's projects names, or a worktree this server made. */
const isKnownFolder = Effect.fn("Codeitoris.isKnownFolder")(function* (
  folder: string,
  path: Path.Path,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) {
  if (!path.isAbsolute(folder)) return false;
  if (isInsideAny(folder, yield* allProjectFolders(projects), path)) return true;
  return yield* isManagedWorktreePath(path.resolve(folder));
});

const unknownFolder = () =>
  problem(403, "codeitoris.unknown-folder", "That folder is not in one of your projects.");

/**
 * The base for a worktree whose HEAD is detached, which the review can't find on its own: the
 * recorded base of a branch at HEAD, else the remote's default branch. Null when HEAD is on a
 * branch.
 */
export const detachedBaseRef = Effect.fn("Codeitoris.detachedBaseRef")(function* (root: string) {
  if ((yield* git(root, ["symbolic-ref", "-q", "HEAD"])) !== null) return null;
  const atHead = yield* git(root, [
    "for-each-ref",
    "--points-at",
    "HEAD",
    "--format=%(refname:short)",
    "refs/heads",
  ]);
  for (const branch of atHead?.split("\n") ?? []) {
    for (const key of ["t3-merge-base", "gh-merge-base"]) {
      const base = yield* git(root, ["config", "--get", `branch.${branch}.${key}`]);
      if (base !== null) return base;
    }
  }
  return yield* git(root, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]);
});

/**
 * What each branch changed since its base, from the same review diff the chat view's diff panel
 * reads. Null where the server has no Git driver.
 */
const makeBranchRange = Effect.gen(function* () {
  const driver = yield* Effect.serviceOption(GitVcsDriver.GitVcsDriver);
  if (Option.isNone(driver)) return null;
  const gitContext = yield* Effect.context<Effect.Services<ReturnType<typeof git>>>();
  return cachedBranchRange((root) =>
    detachedBaseRef(root).pipe(
      Effect.provide(gitContext),
      Effect.flatMap((baseRef) =>
        driver.value.getReviewDiffPreview({
          cwd: root,
          sourceKind: "branch-range",
          // Untracked files come from `git status`, so the review skips its slower untracked pass.
          trackedOnly: true,
          metadataOnly: true,
          ...(baseRef === null ? {} : { baseRef }),
        }),
      ),
      Effect.map(
        (preview) => preview.sources.find((source) => source.kind === "branch-range") ?? null,
      ),
      Effect.orElseSucceed(() => null),
    ),
  );
});

/**
 * The repositories in a session's folder, with branches, uncommitted changes and what each
 * branch changed since its base, for the IDE page's file tree. It reads only a project's folders
 * and the worktrees this server made.
 */
const worktreeRoute = (
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
  branchRange: Effect.Success<typeof makeBranchRange>,
) =>
  route(
    "GET",
    "/worktree",
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const folder = searchParams(request).get("folder") ?? "";
      const path = yield* Path.Path.pipe(Effect.provide(diskContext));
      if (!(yield* isKnownFolder(folder, path, projects, isManagedWorktreePath))) {
        return unknownFolder();
      }
      const view = yield* worktreeView(folder, branchRange).pipe(Effect.provide(diskContext));
      if (view === null) {
        return problem(400, "codeitoris.bad-folder", "Name the folder by its absolute path.");
      }
      return HttpServerResponse.jsonUnsafe(view, { headers: NO_STORE });
    }),
  );

/**
 * Places a review draft's corrections in a folder on this machine, by the re-anchoring steps of
 * plan section 7.4. A file this machine lacks comes back unavailable, so the page shows its notes
 * without code.
 */
const reviewPlaceRoute = (
  cache: ReviewCache | null,
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) =>
  route(
    "POST",
    "/review/place",
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(PlaceRequest, undefined, REVIEW_BODY);
      if (body._tag === "None") {
        return problem(400, "codeitoris.bad-request", "Send the folder, session and files.");
      }
      const path = yield* Path.Path.pipe(Effect.provide(diskContext));
      const { folder, sessionId, files } = body.value;
      if (!(yield* isKnownFolder(folder, path, projects, isManagedWorktreePath))) {
        return unknownFolder();
      }
      const cached = cache === null ? new Map() : yield* cache.originals(sessionId);
      const placed = yield* Effect.forEach(files, (file) => placeFile(folder, file, cached), {
        concurrency: 4,
      }).pipe(Effect.provide(diskContext));
      return HttpServerResponse.jsonUnsafe({ files: placed }, { headers: NO_STORE });
    }),
  );

/** Keeps the original code of corrections written here, on this machine only. */
const reviewCacheRoute = (cache: ReviewCache | null) =>
  route(
    "POST",
    "/review/cache",
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(CacheRequest, undefined, REVIEW_BODY);
      if (body._tag === "None") {
        return problem(
          400,
          "codeitoris.bad-request",
          "Send the session, the ids to keep and the originals to add.",
        );
      }
      if (cache !== null) yield* cache.put(body.value.sessionId, body.value.keep, body.value.add);
      return HttpServerResponse.empty({ status: 204 });
    }),
  );

const noCodeIntel = () =>
  problem(
    503,
    "codeitoris.no-code-intel",
    "This server has no state folder for code intelligence.",
  );

/** Go-to-definition, hover and find references for a spot in a session's file. */
const codeIntelRoute = (
  path: "/code-intel/definition" | "/code-intel/hover" | "/code-intel/references",
  codeIntel: CodeIntel | null,
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) =>
  route(
    "POST",
    path,
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      if (codeIntel === null) return noCodeIntel();
      const body = yield* jsonBody(CodeIntelRequest);
      if (body._tag === "None") {
        return problem(
          400,
          "codeitoris.bad-request",
          "Send the folder, the position and the word.",
        );
      }
      const pathService = yield* Path.Path.pipe(Effect.provide(diskContext));
      if (
        !(yield* isKnownFolder(body.value.folder, pathService, projects, isManagedWorktreePath))
      ) {
        return unknownFolder();
      }
      const request = body.value;
      const answer = yield* Effect.promise((): Promise<unknown> =>
        path === "/code-intel/hover"
          ? codeIntel.hover(request)
          : path === "/code-intel/definition"
            ? codeIntel.definition(request)
            : codeIntel.references(request),
      );
      return HttpServerResponse.jsonUnsafe(answer, { headers: NO_STORE });
    }),
  );

const codeIntelStatusRoute = (codeIntel: CodeIntel | null) =>
  route(
    "GET",
    "/code-intel/status",
    AuthOrchestrationReadScope,
    Effect.sync(() =>
      codeIntel === null
        ? noCodeIntel()
        : HttpServerResponse.jsonUnsafe(codeIntel.status(), { headers: NO_STORE }),
    ),
  );

const codeIntelSettingsRoute = (codeIntel: CodeIntel | null) =>
  route(
    "POST",
    "/code-intel/settings",
    AuthSettingsWriteScope,
    Effect.gen(function* () {
      if (codeIntel === null) return noCodeIntel();
      const body = yield* jsonBody(CodeIntelSettings);
      if (body._tag === "None") {
        return problem(
          400,
          "codeitoris.bad-request",
          `Send {"maxServers": 0 to ${MAX_LANGUAGE_SERVERS}, "idleMinutes": 1 to ${MAX_IDLE_MINUTES}}.`,
        );
      }
      const settings = body.value;
      const saved = yield* Effect.tryPromise({
        try: () => codeIntel.saveSettings(settings),
        catch: () => null,
      }).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (!saved) {
        return problem(
          500,
          "codeitoris.settings-not-saved",
          "The limit applies until this server restarts, but Codeitoris could not save it.",
        );
      }
      return HttpServerResponse.jsonUnsafe(codeIntel.status(), { headers: NO_STORE });
    }),
  );

const StopServerRequest = Schema.Struct({ root: Schema.String });

const codeIntelStopRoute = (codeIntel: CodeIntel | null) =>
  route(
    "POST",
    "/code-intel/stop",
    AuthSettingsWriteScope,
    Effect.gen(function* () {
      if (codeIntel === null) return noCodeIntel();
      const body = yield* jsonBody(StopServerRequest);
      if (body._tag === "None") {
        return problem(400, "codeitoris.bad-request", 'Send {"root": "..."}.');
      }
      const { root } = body.value;
      yield* Effect.promise(() => codeIntel.stopServer(root));
      return HttpServerResponse.jsonUnsafe(codeIntel.status(), { headers: NO_STORE });
    }),
  );

// A commit id or HEAD, never anything Git could read as an option or a range.
const ORIGINAL_REF = /^(?:HEAD|[0-9a-f]{40}|[0-9a-f]{64})$/u;

/**
 * A file as HEAD, or the commit `ref` names, has it, for the old side of the viewer's diff. 404
 * for a file that commit lacks.
 */
const originalFileRoute = (
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  projects: Option.Option<ProjectService.ProjectService["Service"]>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) =>
  route(
    "GET",
    "/worktree/original",
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const params = searchParams(request);
      const folder = params.get("folder") ?? "";
      const file = params.get("path") ?? "";
      const ref = params.get("ref") ?? "HEAD";
      if (!ORIGINAL_REF.test(ref)) {
        return problem(400, "codeitoris.bad-ref", "Name the commit by its full id, or HEAD.");
      }
      const path = yield* Path.Path.pipe(Effect.provide(diskContext));
      if (!(yield* isKnownFolder(folder, path, projects, isManagedWorktreePath))) {
        return unknownFolder();
      }
      const absolute = path.resolve(folder, file);
      if (file === "" || !isInsideAny(path.dirname(absolute), [folder], path)) {
        return problem(400, "codeitoris.bad-path", "Name a file inside the session's folder.");
      }
      const contents = yield* git(
        path.dirname(absolute),
        ["show", `${ref}:./${path.basename(absolute)}`],
        true,
      ).pipe(Effect.provide(diskContext));
      if (contents === null) {
        return problem(404, "codeitoris.not-in-head", "That commit does not have this file.");
      }
      return HttpServerResponse.jsonUnsafe({ contents }, { headers: NO_STORE });
    }),
  );

type ReviewCheckoutDeps = {
  readonly diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>;
  readonly projects: Option.Option<ProjectService.ProjectService["Service"]>;
  readonly worktreesRoot: Effect.Effect<string | null>;
  readonly lock: ReturnType<typeof makeReviewCheckoutLocks>;
};

const checkoutProblem = (error: ReviewCheckoutProblem) =>
  problem(error.status, error.code, error.detail);

/**
 * Runs `work` on the review checkout of a project's pull request, refusing a folder that is no
 * project here. One request at a time per pull request.
 */
const withReviewCheckout = Effect.fn("Codeitoris.withReviewCheckout")(function* <
  A extends { readonly folder: string; readonly number: number },
>(
  deps: ReviewCheckoutDeps,
  body: Option.Option<A>,
  work: (
    request: A,
    worktreesRoot: string,
  ) => Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    ReviewCheckoutProblem,
    Effect.Services<ReturnType<LocalRepos>>
  >,
) {
  if (Option.isNone(body)) {
    return problem(400, "codeitoris.bad-request", "Send the project folder and pull request.");
  }
  const request = body.value;
  const path = yield* Path.Path.pipe(Effect.provide(deps.diskContext));
  if (
    !path.isAbsolute(request.folder) ||
    !isInsideAny(request.folder, yield* allProjectFolders(deps.projects), path)
  ) {
    return unknownFolder();
  }
  const worktreesRoot = yield* deps.worktreesRoot;
  if (worktreesRoot === null) {
    return problem(
      503,
      "codeitoris.no-worktrees-folder",
      "The worktree location in Settings is not a folder this machine can use.",
    );
  }
  return yield* work(request, worktreesRoot).pipe(
    deps.lock(`${path.resolve(request.folder)}#${request.number}`),
    Effect.catchTags({
      ReviewCheckoutProblem: (error) => Effect.succeed(checkoutProblem(error)),
    }),
    Effect.provide(deps.diskContext),
  );
});

/** Checks a pull request out in its own worktree for the review page. See `reviewCheckout.ts`. */
const reviewCheckoutRoute = (deps: ReviewCheckoutDeps) =>
  route(
    "POST",
    "/review-checkout",
    AuthSourceControlWriteScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(ReviewCheckoutRequest);
      return yield* withReviewCheckout(deps, body, (request, worktreesRoot) =>
        prepareReviewCheckout(request, worktreesRoot).pipe(
          Effect.flatMap((view) => json(ReviewCheckoutView, view)),
        ),
      );
    }),
  );

/** Removes a settled pull request's review worktree. */
const removeReviewCheckoutRoute = (deps: ReviewCheckoutDeps) =>
  route(
    "POST",
    "/review-checkout/remove",
    AuthSourceControlWriteScope,
    Effect.gen(function* () {
      const body = yield* jsonBody(RemoveReviewCheckoutRequest);
      return yield* withReviewCheckout(deps, body, (request, worktreesRoot) =>
        removeReviewCheckout(request, worktreesRoot).pipe(
          Effect.as(HttpServerResponse.empty({ status: 204 })),
        ),
      );
    }),
  );

/** A file at a commit in a review worktree, for both sides of a changed file and unchanged ones. */
const reviewCheckoutFileRoute = (
  diskContext: Context.Context<Effect.Services<ReturnType<LocalRepos>>>,
  isManagedWorktreePath: (folder: string) => Effect.Effect<boolean>,
) =>
  route(
    "GET",
    "/review-checkout/file",
    AuthFilesystemReadScope,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const params = searchParams(request);
      const folder = params.get("folder") ?? "";
      const path = yield* Path.Path.pipe(Effect.provide(diskContext));
      if (!path.isAbsolute(folder) || !(yield* isManagedWorktreePath(path.resolve(folder)))) {
        return unknownFolder();
      }
      return yield* reviewFileAt(folder, params.get("commit") ?? "", params.get("path") ?? "").pipe(
        Effect.flatMap((contents) =>
          contents === null
            ? Effect.succeed(
                problem(404, "codeitoris.not-at-commit", "The commit does not have this file."),
              )
            : json(ReviewCheckoutFile, { contents }),
        ),
        Effect.catchTags({
          ReviewCheckoutProblem: (error) => Effect.succeed(checkoutProblem(error)),
        }),
        Effect.provide(diskContext),
      );
    }),
  );

/** Whether a folder is a worktree this server made. False where the server's settings are absent. */
const managedWorktreeCheck = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  if (Option.isNone(config) || Option.isNone(settings)) {
    return (_folder: string) => Effect.succeed(false);
  }
  return yield* makeIsManagedWorktreePath.pipe(
    Effect.provideService(ServerConfig.ServerConfig, config.value),
    Effect.provideService(ServerSettings.ServerSettingsService, settings.value),
  );
});

// Route handlers read request-level services, so the connection is handed to them here.
export const routes = Layer.unwrap(
  Effect.gen(function* () {
    const connection = yield* CodeitorisConnection;
    const diskContext = yield* Effect.context<Effect.Services<ReturnType<LocalRepos>>>();
    const projects = yield* Effect.serviceOption(ProjectService.ProjectService);
    const isManagedWorktreePath = yield* managedWorktreeCheck;
    const serverProjectsRoot = yield* makeServerProjectsRoot;
    const branchRange = yield* makeBranchRange;
    const registerContext = yield* Effect.context<RegisterServices>();
    const reviewCheckout: ReviewCheckoutDeps = {
      diskContext,
      projects,
      worktreesRoot: yield* makeWorktreesRoot,
      lock: makeReviewCheckoutLocks(),
    };
    const { cache } = yield* ReviewCacheService;
    const { codeIntel } = yield* CodeIntelService;
    return Layer.mergeAll(
      statusRoute,
      setBackendRoute,
      signInRoute,
      signInReturnAddressRoute,
      signInReturnRoute,
      cancelSignInRoute,
      signOutRoute,
      skillDiskRoute(makeLocalRepos(), diskContext, projects),
      folderReposRoute(makeFolderRepos(), diskContext, projects),
      serverProjectsRootRoute(serverProjectsRoot),
      threadTaskRoute(connection),
      sessionOpenRoute(registerContext, projects, isManagedWorktreePath),
      worktreeRoute(diskContext, projects, isManagedWorktreePath, branchRange),
      reviewPlaceRoute(cache, diskContext, projects, isManagedWorktreePath),
      reviewCacheRoute(cache),
      originalFileRoute(diskContext, projects, isManagedWorktreePath),
      reviewCheckoutRoute(reviewCheckout),
      removeReviewCheckoutRoute(reviewCheckout),
      reviewCheckoutFileRoute(diskContext, isManagedWorktreePath),
      ...(["/code-intel/definition", "/code-intel/hover", "/code-intel/references"] as const).map(
        (path) => codeIntelRoute(path, codeIntel, diskContext, projects, isManagedWorktreePath),
      ),
      codeIntelStatusRoute(codeIntel),
      codeIntelSettingsRoute(codeIntel),
      codeIntelStopRoute(codeIntel),
      proxyRoute,
    ).pipe(HttpRouter.provideRequest(Layer.succeed(CodeitorisConnection, connection)));
  }),
);
