import {
  CallbackOutcome,
  CodeitorisStatus,
  LOCAL_API_PREFIX,
  LOCAL_PROXY_PREFIX,
  ServerProjectsRoot,
  type SignInReturn,
  SignInReturnAddress,
  type SignInReturnTo,
} from "@conditoris/client/localApi";
import { SkillDiskView } from "@conditoris/client/memory";
import { SessionView } from "@conditoris/client/schemas";
import { FolderRepoView } from "@conditoris/client/tickets";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as PrimaryEnvironmentHttpLayer from "../environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "../environments/primary/target";

/** A local route or the backend behind the proxy refused a request. `message` is fit to show. */
export class CodeitorisApiError extends Schema.TaggedError<CodeitorisApiError>()(
  "CodeitorisApiError",
  { status: Schema.Number, code: Schema.NullOr(Schema.String), detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

const ProblemBody = Schema.Struct({
  code: Schema.optionalKey(Schema.String),
  detail: Schema.optionalKey(Schema.NullOr(Schema.String)),
  title: Schema.optionalKey(Schema.String),
});
const decodeProblem = Schema.decodeUnknownOption(ProblemBody);

function apiError(status: number, body: unknown): CodeitorisApiError {
  const problem = decodeProblem(body);
  const parsed = problem._tag === "Some" ? problem.value : {};
  return new CodeitorisApiError({
    status,
    code: parsed.code ?? null,
    detail:
      parsed.detail ??
      parsed.title ??
      (status === 0
        ? "Codeitoris could not reach this environment's server."
        : `The request failed with HTTP ${status}.`),
  });
}

/** One call to this environment's server. Fails with a `CodeitorisApiError` fit to show. */
export function send(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  query?: Record<string, string>,
  signal?: AbortSignal,
): Promise<unknown> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const base = HttpClientRequest.make(method)(resolvePrimaryEnvironmentHttpUrl(path, query));
      const request = body === undefined ? base : HttpClientRequest.bodyJsonUnsafe(base, body);
      const response = yield* client
        .execute(request)
        .pipe(Effect.mapError(() => apiError(0, undefined)));
      const json: unknown = yield* response.json.pipe(Effect.orElseSucceed(() => undefined));
      if (response.status >= 400) return yield* apiError(response.status, json);
      return json;
    }).pipe(Effect.provide(PrimaryEnvironmentHttpLayer.layer)),
    signal === undefined ? undefined : { signal },
  );
}

export function decodeWith<A>(decode: (input: unknown) => A) {
  return (json: unknown): A => {
    try {
      return decode(json);
    } catch {
      throw new CodeitorisApiError({
        status: 200,
        code: null,
        detail: "This environment's server sent an answer Codeitoris could not read.",
      });
    }
  };
}

const decodeStatus = decodeWith(Schema.decodeUnknownSync(CodeitorisStatus));
const decodeSessions = decodeWith(Schema.decodeUnknownSync(Schema.Array(SessionView)));
const decodeReturnAddress = decodeWith(Schema.decodeUnknownSync(SignInReturnAddress));
const decodeOutcome = decodeWith(Schema.decodeUnknownSync(CallbackOutcome));
const decodeSkillDisk = decodeWith(Schema.decodeUnknownSync(Schema.Array(SkillDiskView)));
const decodeFolderRepos = decodeWith(Schema.decodeUnknownSync(Schema.Array(FolderRepoView)));
const decodeServerProjectsRoot = decodeWith(Schema.decodeUnknownSync(ServerProjectsRoot));

const local = (path: string) => `${LOCAL_API_PREFIX}${path}`;
export const proxied = (path: string) => `${LOCAL_PROXY_PREFIX}${path}`;

export const codeitorisApi = {
  status: (refresh = false) =>
    send("GET", local("/status"), undefined, refresh ? { refresh: "1" } : undefined).then(
      decodeStatus,
    ),
  setBackendUrl: (url: string | null) =>
    send("POST", local("/backend"), { url }).then(decodeStatus),
  startSignIn: (returnTo?: SignInReturnTo) =>
    send("POST", local("/sign-in"), returnTo === undefined ? undefined : { returnTo }).then(
      decodeStatus,
    ),
  signInReturnAddress: () =>
    send("GET", local("/sign-in/return-address")).then(decodeReturnAddress),
  returnSignIn: (handoff: SignInReturn) =>
    send("POST", local("/sign-in/return"), handoff).then(decodeOutcome),
  cancelSignIn: () => send("POST", local("/sign-in/cancel")).then(decodeStatus),
  signOut: () => send("POST", local("/sign-out")).then(decodeStatus),
  sessions: () => send("GET", proxied("/auth/sessions")).then(decodeSessions),
  revokeSession: (id: string) =>
    send("POST", proxied(`/auth/sessions/${encodeURIComponent(id)}`), undefined, {
      method: "DELETE",
    }).then(() => undefined),
  notices: () => send("GET", proxied("/auth/sessions/notices")).then(decodeSessions),
  markNoticesSeen: (through: string) =>
    send("POST", proxied("/auth/sessions/notices/seen"), { through }).then(() => undefined),
  /** Which skills that reach this member's sessions are on this machine's disk. */
  skillDisk: () => send("GET", local("/skills/disk")).then(decodeSkillDisk),
  /** The GitHub repository each local project folder and tracked folder holds. */
  folderRepos: () => send("GET", local("/repos")).then(decodeFolderRepos),
  serverProjectsRoot: () =>
    send("GET", local("/server-projects/root")).then((json) => decodeServerProjectsRoot(json).root),
};

export type BackendMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * A call to the backend's `/v1` through this environment's proxy. The server's CORS policy
 * allows only GET and POST, so other methods go as POST with `?method=`.
 */
export function callBackend<A>(
  method: BackendMethod,
  path: string,
  decode: (json: unknown) => A,
  options: { readonly body?: unknown; readonly query?: Record<string, string> } = {},
): Promise<A> {
  const query =
    method === "GET" || method === "POST" ? options.query : { ...options.query, method };
  return send(method === "GET" ? "GET" : "POST", proxied(path), options.body, query).then(decode);
}
