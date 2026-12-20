import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { describe, expect, it } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import {
  gitHubRepositoryName,
  NO_GITHUB_REPOSITORY,
  openBackendSession,
  registerBackendSession,
  toolCallFailure,
} from "./backendSessionOpen.ts";
import { THREAD_HEADER, WORKING_DIRECTORY_HEADER } from "./codeitorisMcpServer.ts";

describe("gitHubRepositoryName", () => {
  it("reads owner/name from GitHub remotes in every form git accepts", () => {
    expect(gitHubRepositoryName("https://github.com/Conditoris/codeitoris.git")).toBe(
      "conditoris/codeitoris",
    );
    expect(gitHubRepositoryName("git@github.com:Conditoris/codeitoris.git")).toBe(
      "conditoris/codeitoris",
    );
    expect(gitHubRepositoryName("ssh://git@ssh.github.com:443/conditoris/codeitoris")).toBe(
      "conditoris/codeitoris",
    );
    expect(gitHubRepositoryName("https://user:token@github.com/conditoris/codeitoris")).toBe(
      "conditoris/codeitoris",
    );
  });

  it("leaves out remotes that are not a GitHub repository", () => {
    expect(gitHubRepositoryName("https://gitlab.com/conditoris/codeitoris.git")).toBeNull();
    expect(gitHubRepositoryName("https://github.com/conditoris/codeitoris/tree/dev")).toBeNull();
    expect(gitHubRepositoryName("D:/mirrors/codeitoris.git")).toBeNull();
  });
});

describe("toolCallFailure", () => {
  const opened = { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "{}" }] } };

  it("accepts a result as JSON or as an event stream", () => {
    expect(toolCallFailure(200, JSON.stringify(opened), "session_open")).toBeNull();
    const stream = `event: message\ndata: ${JSON.stringify(opened)}\n\n`;
    expect(toolCallFailure(200, stream, "session_open")).toBeNull();
  });

  it("reports a refusal, a JSON-RPC error and an HTTP error", () => {
    const refused = { result: { isError: true, content: [{ type: "text", text: "No develop." }] } };
    expect(toolCallFailure(200, JSON.stringify(refused), "session_open")).toBe("No develop.");
    expect(
      toolCallFailure(200, JSON.stringify({ error: { message: "Bad." } }), "session_open"),
    ).toBe("Bad.");
    expect(toolCallFailure(401, "", "session_open")).toBe("The backend answered HTTP 401.");
  });
});

describe("openBackendSession", () => {
  interface StubRepo {
    readonly origin?: string;
    readonly branch?: string;
  }

  const output = (stdout: string | null) => ({
    stdout: stdout === null ? "" : `${stdout}\n`,
    stderr: "",
    code: ChildProcessSpawner.ExitCode(stdout === null ? 128 : 0),
    timedOut: false,
    stdoutTruncated: false,
    stderrTruncated: false,
    stdoutInvalidUtf8: false,
    stderrInvalidUtf8: false,
  });

  /** git as it answers in a folder whose repositories are `repos`, keyed by their root. */
  const stubGit = (repos: Readonly<Record<string, StubRepo>>) =>
    ProcessRunner.ProcessRunner.of({
      run: ({ args }) => {
        const [, directory = "", ...command] = args;
        const repo = repos[directory];
        const answers: Record<string, string | undefined> = {
          "rev-parse --show-toplevel": repo === undefined ? undefined : directory,
          "remote get-url origin": repo?.origin,
          "rev-parse --abbrev-ref HEAD": repo?.branch,
        };
        return Effect.succeed(output(answers[command.join(" ")] ?? null));
      },
    });

  const headersOf = (init: RequestInit | undefined) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value;
    });
    return headers;
  };

  /** The backend as seen by the requests it gets: `session_open` succeeds every time. */
  const recordBackend = () => {
    const requests: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
    const fetchStub = (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({
        url: String(url),
        headers: headersOf(init),
        body: JSON.parse(String(init?.body)),
      });
      return Response.json({ jsonrpc: "2.0", id: 1, result: { content: [] } });
    }) as typeof globalThis.fetch;
    const backend = {
      baseUrl: new URL("https://backend.example.com/base"),
      token: "secret",
      fetch: fetchStub,
    };
    return { requests, backend };
  };

  const sentRepos = (requests: ReadonlyArray<{ body: unknown }>) =>
    requests.map(
      ({ body }) => (body as { params: { arguments: { repos: unknown } } }).params.arguments.repos,
    );

  effectIt.effect("calls session_open as the agent would, with the folder's repository", () =>
    Effect.gen(function* () {
      const { requests, backend } = recordBackend();
      yield* openBackendSession(backend, {
        workingDirectory: "/work/codeitoris",
        thread: "thread-1",
      }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          stubGit({
            "/work/codeitoris": {
              origin: "git@github.com:Conditoris/codeitoris.git",
              branch: "dev",
            },
          }),
        ),
      );

      expect(requests).toHaveLength(1);
      const [request] = requests;
      expect(request?.url).toBe("https://backend.example.com/base/mcp");
      expect(request?.headers).toEqual({
        authorization: "Bearer secret",
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        [WORKING_DIRECTORY_HEADER.toLowerCase()]: "/work/codeitoris",
        [THREAD_HEADER.toLowerCase()]: "thread-1",
      });
      expect(request?.body).toEqual({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "session_open",
          arguments: {
            repos: [{ name: "conditoris/codeitoris", branch: "dev", path: "/work/codeitoris" }],
          },
        },
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  effectIt.effect("joins the task it was given", () =>
    Effect.gen(function* () {
      const { requests, backend } = recordBackend();
      yield* openBackendSession(
        backend,
        { workingDirectory: "/work/codeitoris", thread: "thread-1" },
        "task-7",
      ).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          stubGit({ "/work/codeitoris": { origin: "https://github.com/conditoris/codeitoris" } }),
        ),
      );
      const body = requests[0]?.body as { params: { arguments: unknown } } | undefined;
      expect(body?.params.arguments).toEqual({
        repos: [{ name: "conditoris/codeitoris", path: "/work/codeitoris" }],
        taskId: "task-7",
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  effectIt.effect("finds the repositories directly inside a folder that is not one", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "codeitoris-session-" });
      const app = path.join(folder, "app");
      const mirror = path.join(folder, "mirror");
      for (const repo of [app, mirror]) {
        yield* fileSystem.makeDirectory(path.join(repo, ".git"), { recursive: true });
      }
      yield* fileSystem.makeDirectory(path.join(folder, "notes"));

      const { requests, backend } = recordBackend();
      yield* openBackendSession(backend, { workingDirectory: folder, thread: null }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          stubGit({
            [app]: { origin: "https://github.com/conditoris/app", branch: "HEAD" },
            [mirror]: { origin: "https://gitlab.com/conditoris/mirror" },
          }),
        ),
      );
      expect(sentRepos(requests)).toEqual([[{ name: "conditoris/app", path: app }]]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  effectIt.effect("sends nothing for a folder without a GitHub repository", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const empty = yield* fileSystem.makeTempDirectoryScoped({ prefix: "codeitoris-session-" });
      const { requests, backend } = recordBackend();
      const repos = { "/work/mirror": { origin: "https://gitlab.com/conditoris/mirror" } };
      for (const folder of [empty, "/work/mirror"]) {
        yield* openBackendSession(backend, { workingDirectory: folder, thread: null }).pipe(
          Effect.provideService(ProcessRunner.ProcessRunner, stubGit(repos)),
        );
      }
      expect(requests).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  effectIt.effect("says why it opened no session, for the IDE to show", () =>
    Effect.gen(function* () {
      const { requests, backend } = recordBackend();
      const git = stubGit({ "/work/mirror": { origin: "https://gitlab.com/conditoris/mirror" } });
      const noRepo = yield* registerBackendSession(backend, {
        workingDirectory: "/work/mirror",
        thread: "thread-1",
      }).pipe(Effect.provideService(ProcessRunner.ProcessRunner, git));
      expect(noRepo).toBe(NO_GITHUB_REPOSITORY);
      expect(requests).toEqual([]);

      const refusing = {
        ...backend,
        fetch: (async () =>
          Response.json({
            jsonrpc: "2.0",
            id: 1,
            result: { isError: true, content: [{ text: "Not a member of this repository." }] },
          })) as typeof globalThis.fetch,
      };
      const refused = yield* registerBackendSession(refusing, {
        workingDirectory: "/work/codeitoris",
        thread: "thread-1",
      }).pipe(
        Effect.provideService(
          ProcessRunner.ProcessRunner,
          stubGit({ "/work/codeitoris": { origin: "https://github.com/conditoris/codeitoris" } }),
        ),
      );
      expect(refused).toBe("Not a member of this repository.");
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
