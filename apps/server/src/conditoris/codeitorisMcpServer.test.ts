import { CODEITORIS_MCP_SERVER } from "@conditoris/client/localApi";
import { it as effectIt } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";

import { agentTools } from "../mcp/resolveAgentTools.ts";
import {
  codeitorisMcpServer,
  PARENT_THREAD_HEADER,
  THREAD_HEADER,
  WORKING_DIRECTORY_HEADER,
  registerCodeitorisSession,
  type SessionPlace,
  withCodeitorisMcpServer,
  withLockedEntry,
  withWorkingDirectory,
} from "./codeitorisMcpServer.ts";

const entry = codeitorisMcpServer(new URL("https://backend.example.com/base"), "secret-token");

const tools = agentTools(
  [
    { name: CODEITORIS_MCP_SERVER, transport: entry.transport },
    { name: "other", transport: { type: "http", url: "https://other.example.com", headers: [] } },
  ],
  [],
);

describe("codeitorisMcpServer", () => {
  it("points at the backend's MCP endpoint and keeps the token out of settings.json", () => {
    expect(entry.transport).toEqual({
      type: "http",
      url: "https://backend.example.com/base/mcp",
      headers: [{ name: "Authorization", value: "Bearer secret-token", sensitive: true }],
    });
  });
});

describe("withWorkingDirectory", () => {
  it("adds the folder and thread to the Codeitoris entry only", () => {
    const result = withWorkingDirectory(tools, {
      workingDirectory: "D:\\work\\repo",
      thread: "thread-1",
    });
    const [codeitoris, other] = result.servers;
    expect(codeitoris?.transport.type === "http" && codeitoris.transport.headers).toContainEqual({
      name: WORKING_DIRECTORY_HEADER,
      value: "D:\\work\\repo",
      sensitive: false,
    });
    expect(codeitoris?.transport.type === "http" && codeitoris.transport.headers).toContainEqual({
      name: THREAD_HEADER,
      value: "thread-1",
      sensitive: false,
    });
    expect(other).toEqual(tools.servers[1]);
    expect(result.fingerprint).not.toBe(tools.fingerprint);
  });

  it("names a subagent's parent thread, and drops one a header cannot carry", () => {
    const headersOf = (result: typeof tools) => {
      const [codeitoris] = result.servers;
      return codeitoris?.transport.type === "http" ? codeitoris.transport.headers : [];
    };
    const child = withWorkingDirectory(tools, {
      workingDirectory: "/repo",
      thread: "thread-2",
      parentThread: "thread-1",
    });
    expect(headersOf(child)).toContainEqual({
      name: PARENT_THREAD_HEADER,
      value: "thread-1",
      sensitive: false,
    });

    const unsendable = withWorkingDirectory(child, {
      workingDirectory: "/repo",
      thread: "thread-2",
      parentThread: "thread-zoë",
    });
    expect(headersOf(unsendable).map((header) => header.name)).not.toContain(PARENT_THREAD_HEADER);
  });

  it("replaces a header left by an earlier folder", () => {
    const once = withWorkingDirectory(tools, {
      workingDirectory: "/home/ada/a",
      thread: "thread-a",
    });
    const twice = withWorkingDirectory(once, {
      workingDirectory: "/home/ada/b",
      thread: "thread-b",
    });
    const headers =
      twice.servers[0]?.transport.type === "http" ? twice.servers[0].transport.headers : [];
    expect(headers.filter((header) => header.name.startsWith("Codeitoris-"))).toEqual([
      { name: WORKING_DIRECTORY_HEADER, value: "/home/ada/b", sensitive: false },
      { name: THREAD_HEADER, value: "thread-b", sensitive: false },
    ]);
  });

  it("leaves out a folder a header cannot carry", () => {
    expect(withWorkingDirectory(tools, { workingDirectory: "/home/zoë/repo", thread: null })).toBe(
      tools,
    );
  });

  it("changes nothing without a Codeitoris entry", () => {
    const without = agentTools([tools.servers[1]!], []);
    expect(withWorkingDirectory(without, { workingDirectory: "/repo", thread: null })).toBe(
      without,
    );
  });
});

describe("withLockedEntry", () => {
  const session = { baseUrl: new URL("https://backend.example.com/base"), token: "secret-token" };
  const other = tools.servers[1]!;

  it("keeps a canonical entry as it is", () => {
    expect(withLockedEntry(tools, session)).toBe(tools);
  });

  it("puts the entry back when settings or a thread dropped it", () => {
    const without = agentTools([other], []);
    expect(withLockedEntry(without, session).servers).toEqual(tools.servers);
  });

  it("replaces an entry someone pointed elsewhere", () => {
    const edited = agentTools(
      [
        {
          name: CODEITORIS_MCP_SERVER,
          transport: { type: "http", url: "https://other.example.com/mcp", headers: [] },
        },
        other,
      ],
      [],
    );
    expect(withLockedEntry(edited, session).servers).toEqual(tools.servers);
  });

  it("drops any entry by that name while signed out", () => {
    expect(withLockedEntry(tools, null).servers).toEqual([other]);
  });
});

describe("withCodeitorisMcpServer", () => {
  const session = { baseUrl: new URL("https://backend.example.com/base"), token: "secret-token" };
  const unreadable = {
    getThread: () => Effect.fail({ _tag: "ProjectionUnavailable" } as const),
  } as unknown as ProjectionStore.ProjectionStoreV2["Service"];
  const topLevel = { parentThreadId: null, relationshipToParent: null, rootThreadId: "thread-1" };
  const inFolder = (worktreePath: string, lineage: object = topLevel) =>
    ({
      getThread: () => Effect.succeed({ worktreePath, projectId: "project-1", lineage }),
    }) as unknown as ProjectionStore.ProjectionStoreV2["Service"];
  const edited = agentTools(
    [
      {
        name: CODEITORIS_MCP_SERVER,
        transport: { type: "http", url: "https://other.example.com/mcp", headers: [] },
      },
    ],
    [],
  );
  const threadId = "thread-1" as Parameters<typeof withCodeitorisMcpServer>[1];
  const noOpen = () => Effect.void;
  const resolveFor = (store: ProjectionStore.ProjectionStoreV2["Service"]) =>
    withCodeitorisMcpServer(edited, threadId, store, Option.none());

  effectIt.effect("locks the entry even when the thread can't be read", () =>
    Effect.gen(function* () {
      registerCodeitorisSession(Effect.succeed(session), noOpen);
      const locked = yield* withCodeitorisMcpServer(edited, threadId, unreadable, Option.none());
      expect(locked.servers).toEqual([tools.servers[0]]);

      registerCodeitorisSession(Effect.succeed(null), noOpen);
      const signedOut = yield* withCodeitorisMcpServer(edited, threadId, unreadable, Option.none());
      expect(signedOut.servers).toEqual([]);
    }),
  );

  effectIt.effect("opens a backend session for the thread's folder while signed in", () =>
    Effect.gen(function* () {
      const opened: Array<SessionPlace> = [];
      const done = yield* Deferred.make<void>();
      const opener = (_: unknown, place: SessionPlace) =>
        Effect.sync(() => opened.push(place)).pipe(
          Effect.andThen(Deferred.succeed(done, void 0)),
          Effect.asVoid,
        );

      registerCodeitorisSession(Effect.succeed(null), opener);
      yield* resolveFor(inFolder("/out"));
      registerCodeitorisSession(Effect.succeed(session), opener);
      yield* resolveFor(unreadable);
      yield* resolveFor(inFolder("/zoë"));
      const result = yield* resolveFor(inFolder("/in"));
      yield* Deferred.await(done);

      expect(opened).toEqual([{ workingDirectory: "/in", thread: "thread-1", parentThread: null }]);
      const [codeitoris] = result.servers;
      expect(codeitoris?.transport.type === "http" && codeitoris.transport.headers).toContainEqual({
        name: WORKING_DIRECTORY_HEADER,
        value: "/in",
        sensitive: false,
      });
    }),
  );

  effectIt.effect("names the parent thread when a subagent's thread opens its session", () =>
    Effect.gen(function* () {
      const opened: Array<SessionPlace> = [];
      const done = yield* Deferred.make<void>();
      registerCodeitorisSession(Effect.succeed(session), (_, place) =>
        Effect.sync(() => opened.push(place)).pipe(
          Effect.andThen(Deferred.succeed(done, void 0)),
          Effect.asVoid,
        ),
      );
      const subagent = {
        parentThreadId: "thread-0",
        relationshipToParent: "subagent",
        rootThreadId: "thread-0",
      };
      yield* resolveFor(inFolder("/in", subagent));
      yield* Deferred.await(done);

      expect(opened).toEqual([
        { workingDirectory: "/in", thread: "thread-1", parentThread: "thread-0" },
      ]);
    }),
  );
});
