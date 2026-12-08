import { backendEndpoint } from "@conditoris/client/client";
import { parseGitRemoteRepository } from "@t3tools/shared/git";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ProcessRunner from "../processRunner.ts";
import { unsetInheritedRepositoryEnv } from "../vcs/VcsProcess.ts";
import { type CodeitorisSession, WORKING_DIRECTORY_HEADER } from "./codeitorisMcpServer.ts";

export interface SessionRepo {
  readonly name: string;
  readonly branch?: string;
  readonly path: string;
}

const GITHUB_HOSTS: ReadonlySet<string> = new Set([
  "github.com",
  "www.github.com",
  "ssh.github.com",
]);
// The backend takes at most this many repositories in one session_open.
const MAX_REPOS = 20;
const GIT_TIMEOUT = Duration.seconds(5);
const REQUEST_TIMEOUT_MS = 10_000;

/** `owner/name` of a GitHub remote, or null for a remote on any other host. */
export function gitHubRepositoryName(remoteUrl: string): string | null {
  const parsed = parseGitRemoteRepository(remoteUrl);
  if (parsed === null || !GITHUB_HOSTS.has(parsed.host)) return null;
  return parsed.path.split("/").length === 2 ? parsed.path : null;
}

/** The `tools/call` an agent would send for `session_open` from `workingDirectory`. */
export function sessionOpenRequest(
  session: CodeitorisSession,
  workingDirectory: string,
  repos: ReadonlyArray<SessionRepo>,
): { readonly url: string; readonly init: RequestInit } {
  return {
    url: backendEndpoint(session.baseUrl, "/mcp").href,
    init: {
      method: "POST",
      headers: {
        authorization: `Bearer ${session.token}`,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        [WORKING_DIRECTORY_HEADER]: workingDirectory,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "session_open", arguments: { repos } },
      }),
    },
  };
}

interface JsonRpcReply {
  readonly error?: { readonly message?: unknown };
  readonly result?: {
    readonly isError?: unknown;
    readonly content?: ReadonlyArray<{ readonly text?: unknown }>;
  };
}

/** Why the backend did not open the session, or null when it did. Reads JSON or an event stream. */
export function sessionOpenFailure(status: number, body: string): string | null {
  if (status < 200 || status >= 300) return `The backend answered HTTP ${status}.`;
  const events = body
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim());
  let reply: JsonRpcReply | null;
  try {
    reply = JSON.parse(events.at(-1) ?? body) as JsonRpcReply | null;
  } catch {
    return "The backend's answer is not JSON-RPC.";
  }
  if (reply?.error !== undefined) return String(reply.error.message ?? "JSON-RPC error");
  if (reply?.result === undefined) return "The backend's answer has no result.";
  if (reply.result.isError === true) {
    return String(reply.result.content?.[0]?.text ?? "session_open failed.");
  }
  return null;
}

const git = Effect.fn("Codeitoris.git")(function* (directory: string, args: ReadonlyArray<string>) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const env = unsetInheritedRepositoryEnv(
    yield* HostProcess.Environment,
    yield* HostProcess.Platform,
  );
  const result = yield* runner
    .run({
      command: "git",
      args: ["-C", directory, ...args],
      env,
      timeout: GIT_TIMEOUT,
      timeoutBehavior: "timedOutResult",
    })
    .pipe(Effect.option);
  if (Option.isNone(result) || result.value.timedOut || result.value.code !== 0) return null;
  const output = result.value.stdout.trim();
  return output === "" ? null : output;
});

const describeRepo = Effect.fn("Codeitoris.describeRepo")(function* (root: string) {
  const origin = yield* git(root, ["remote", "get-url", "origin"]);
  const name = origin === null ? null : gitHubRepositoryName(origin);
  if (name === null) return null;
  const branch = yield* git(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return {
    name,
    path: root,
    ...(branch === null || branch === "HEAD" ? {} : { branch }),
  } satisfies SessionRepo;
});

const childRepoRoots = Effect.fn("Codeitoris.childRepoRoots")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fileSystem.readDirectory(folder).pipe(Effect.orElseSucceed(() => []));
  const roots = entries.toSorted().map((entry) => path.join(folder, entry));
  return yield* Effect.filter(roots, (child) =>
    fileSystem.exists(path.join(child, ".git")).pipe(Effect.orElseSucceed(() => false)),
  );
});

/**
 * The repository the folder is in, or else each repository directly inside it. Only those whose
 * origin is on GitHub, since the backend names a repository by its GitHub `owner/name`.
 */
export const gitHubReposIn = Effect.fn("Codeitoris.gitHubReposIn")(function* (folder: string) {
  const root = yield* git(folder, ["rev-parse", "--show-toplevel"]);
  const roots = root === null ? yield* childRepoRoots(folder) : [root];
  const repos = yield* Effect.forEach(roots.slice(0, MAX_REPOS), describeRepo, { concurrency: 4 });
  return repos.filter((repo) => repo !== null);
});

/**
 * Registers the thread's session with the backend, as the agent's own `session_open` would, so a
 * session shows even when its agent never calls the backend. Skips a folder with no GitHub
 * repository. Never fails. A refusal is logged once, and the agent can still call `session_open`
 * itself.
 */
export const openBackendSession = Effect.fn("Codeitoris.openBackendSession")(function* (
  fetchImpl: typeof globalThis.fetch,
  session: CodeitorisSession,
  workingDirectory: string,
) {
  const repos = yield* gitHubReposIn(workingDirectory);
  if (repos.length === 0) return;
  const request = sessionOpenRequest(session, workingDirectory, repos);
  const failure = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetchImpl(request.url, {
        ...request.init,
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
      return sessionOpenFailure(response.status, await response.text());
    },
    catch: () => "Can't reach the backend.",
  }).pipe(Effect.catch((reason) => Effect.succeed(reason)));
  if (failure !== null) {
    yield* Effect.logWarning("Could not register the thread's session with Codeitoris.", {
      workingDirectory,
      failure,
    });
  }
});
