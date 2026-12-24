import { type BackendClientOptions, sendToBackend } from "@conditoris/client/client";
import { parseGitRemoteRepository } from "@t3tools/shared/git";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ProcessRunner from "../processRunner.ts";
import { unsetInheritedRepositoryEnv } from "../vcs/VcsProcess.ts";
import { placeHeaders, type SessionPlace } from "./codeitorisMcpServer.ts";
import { makeDiskAnswers } from "./gitFromDisk.ts";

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

/** `owner/name` of a GitHub remote, or null for a remote on any other host. */
export function gitHubRepositoryName(remoteUrl: string): string | null {
  const parsed = parseGitRemoteRepository(remoteUrl);
  if (parsed === null || !GITHUB_HOSTS.has(parsed.host)) return null;
  return parsed.path.split("/").length === 2 ? parsed.path : null;
}

/** The `tools/call` an agent would send to `/mcp` for `tool` from `place`. */
function toolCallRequest(
  place: SessionPlace,
  tool: string,
  args: Readonly<Record<string, unknown>>,
): RequestInit {
  return {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      ...placeHeaders(place),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: tool, arguments: args },
    }),
  };
}

interface JsonRpcReply {
  readonly error?: { readonly message?: unknown };
  readonly result?: {
    readonly isError?: unknown;
    readonly content?: ReadonlyArray<{ readonly text?: unknown }>;
  };
}

/** Why the backend refused a tool call, or null when it did not. Reads JSON or an event stream. */
export function toolCallFailure(status: number, body: string, tool: string): string | null {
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
    return String(reply.result.content?.[0]?.text ?? `${tool} failed.`);
  }
  return null;
}

/** Git's output, trimmed unless `raw`, or null when git fails or prints nothing. */
export const git = Effect.fn("Codeitoris.git")(function* (
  directory: string,
  args: ReadonlyArray<string>,
  raw = false,
) {
  const runner = yield* ProcessRunner.ProcessRunner;
  const platform = yield* HostProcess.Platform;
  const env = unsetInheritedRepositoryEnv(yield* HostProcess.Environment, platform);
  const result = yield* makeDiskAnswers(platform)(
    { cwd: directory, args },
    {
      fromDisk: ({ exitCode, stdout }) => ({ exitCode, stdout }),
      outcome: (outcome) => outcome,
    },
    runner
      .run({
        command: "git",
        args: ["-C", directory, ...args],
        env,
        timeout: GIT_TIMEOUT,
        timeoutBehavior: "timedOutResult",
      })
      .pipe(
        Effect.map(({ code, stdout, timedOut }) => ({
          exitCode: timedOut ? -1 : Number(code),
          stdout,
        })),
        Effect.orElseSucceed(() => ({ exitCode: -1, stdout: "" })),
      ),
  );
  if (result.exitCode !== 0) return null;
  const output = raw ? result.stdout : result.stdout.trim();
  return output.trim() === "" ? null : output;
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

export const childRepoRoots = Effect.fn("Codeitoris.childRepoRoots")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const names = yield* fileSystem.readDirectory(folder).pipe(Effect.orElseSucceed(() => []));
  const roots = names.map((name) => path.join(folder, name)).toSorted();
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
 * Calls one of the backend's session tools as the agent working in `place` would.
 * Returns why it failed, or null. Never fails.
 */
export const callSessionTool = Effect.fn("Codeitoris.callSessionTool")(function* (
  backend: BackendClientOptions,
  place: SessionPlace,
  tool: string,
  args: Readonly<Record<string, unknown>>,
) {
  return yield* sendToBackend(backend, "/mcp", toolCallRequest(place, tool, args)).pipe(
    Effect.flatMap((response) =>
      Effect.promise(() => response.text().catch(() => "")).pipe(
        Effect.map((body) => toolCallFailure(response.status, body, tool)),
      ),
    ),
    Effect.orElseSucceed(() => "Can't reach the backend."),
  );
});

export const NO_GITHUB_REPOSITORY =
  "This folder has no repository with a GitHub origin, and the backend names repositories by their GitHub owner and name.";

/**
 * Calls `session_open` for the thread as its agent would. Returns why it failed, or null. Never
 * fails. With `taskId` the session joins that task.
 */
export const registerBackendSession = Effect.fn("Codeitoris.registerBackendSession")(function* (
  backend: BackendClientOptions,
  place: SessionPlace,
  taskId: string | null = null,
) {
  const repos = yield* gitHubReposIn(place.workingDirectory);
  if (repos.length === 0) return NO_GITHUB_REPOSITORY;
  return yield* callSessionTool(backend, place, "session_open", {
    repos,
    ...(taskId === null ? {} : { taskId }),
  });
});

/**
 * Registers the thread's session with the backend, as the agent's own `session_open` would, so a
 * session shows even when its agent never calls the backend. Skips a folder with no GitHub
 * repository. Never fails. A refusal is logged once, and the agent can still call `session_open`
 * itself. With `taskId` the session joins that task.
 */
export const openBackendSession = Effect.fn("Codeitoris.openBackendSession")(function* (
  backend: BackendClientOptions,
  place: SessionPlace,
  taskId: string | null = null,
) {
  const failure = yield* registerBackendSession(backend, place, taskId);
  if (failure !== null && failure !== NO_GITHUB_REPOSITORY) {
    yield* Effect.logWarning("Could not register the thread's session with Codeitoris.", {
      workingDirectory: place.workingDirectory,
      failure,
    });
  }
});
