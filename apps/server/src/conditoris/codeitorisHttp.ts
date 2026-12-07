import { backendEndpoint, failureOf, proxiedBackendPath } from "@conditoris/client/client";
import {
  CodeitorisStatus,
  LOCAL_API_PREFIX,
  LOCAL_PROXY_PREFIX,
  SetBackendRequest,
} from "@conditoris/client/localApi";
import { isSessionEnded } from "@conditoris/client/problem";
import {
  type AuthEnvironmentScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
} from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";

import { authenticateMediaRequest } from "../auth/http.ts";
import { CodeitorisConnection, CodeitorisRequestError } from "./CodeitorisConnection.ts";

const NO_STORE = { "cache-control": "no-store" };
const PROBLEM_JSON = "application/problem+json";
const MAX_BODY_BYTES = 1024 * 1024;
// The desktop renderer is cross-origin, and the server's CORS policy allows only GET and POST.
const PROXIED_METHODS: ReadonlySet<string> = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const encodeStatus = Schema.encodeEffect(CodeitorisStatus);
const decodeSetBackend = Schema.decodeUnknownEffect(SetBackendRequest);

const problem = (status: number, code: string, detail: string, title = "Codeitoris") =>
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

const searchParams = (request: HttpServerRequest.HttpServerRequest) =>
  new URLSearchParams(request.url.split("?", 2)[1] ?? "");

const readBody = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  if (Number(request.headers["content-length"] ?? "0") > MAX_BODY_BYTES) return null;
  return yield* request.arrayBuffer.pipe(
    Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.bytes(MAX_BODY_BYTES)),
    Effect.orElseSucceed(() => null),
  );
});

const route = (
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
    authenticateMediaRequest(scope).pipe(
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

const setBackendRoute = route(
  "POST",
  "/backend",
  AuthSettingsWriteScope,
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const body = yield* request.json.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, ByteSize.kibibytes(16)),
      Effect.flatMap(decodeSetBackend),
      Effect.option,
    );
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

const signInRoute = action("/sign-in", (connection) => connection.startSignIn);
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
    yield* authenticateMediaRequest(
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
    const contentType = request.headers["content-type"];

    const response = yield* Effect.tryPromise({
      try: (signal) =>
        (globalThis.fetch as typeof fetch)(
          `${backendEndpoint(active.baseUrl, path).href}${query}`,
          {
            method,
            headers: {
              authorization: `Bearer ${active.token}`,
              accept: request.headers.accept ?? "application/json",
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
      if (isSessionEnded(failure)) yield* connection.endSession(failure.message);
      return HttpServerResponse.jsonUnsafe(json ?? { title: "Unauthorized", status: 401 }, {
        status: 401,
        contentType: PROBLEM_JSON,
        headers: NO_STORE,
      });
    }

    const headers: Record<string, string> = { ...NO_STORE, "x-content-type-options": "nosniff" };
    for (const [name, value] of response.headers) {
      if (RESPONSE_HEADERS_KEPT.has(name)) headers[name] = value;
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

// Route handlers read request-level services, so the connection is handed to them here.
export const routes = Layer.unwrap(
  Effect.map(CodeitorisConnection, (connection) =>
    Layer.mergeAll(
      statusRoute,
      setBackendRoute,
      signInRoute,
      cancelSignInRoute,
      signOutRoute,
      proxyRoute,
    ).pipe(HttpRouter.provideRequest(Layer.succeed(CodeitorisConnection, connection))),
  ),
);
