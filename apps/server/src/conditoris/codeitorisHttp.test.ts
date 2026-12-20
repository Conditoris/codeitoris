// @effect-diagnostics nodeBuiltinImport:off - the disk test writes skill files with plain fs before the route reads them.
import { makeBackendClient } from "@conditoris/client/client";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import {
  AuthFilesystemReadScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  AuthSettingsWriteScope,
  type AuthEnvironmentScope,
} from "@t3tools/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ProcessRunner from "../processRunner.ts";
import { CodeitorisConnection } from "./CodeitorisConnection.ts";
import { routes } from "./codeitorisHttp.ts";
import { CodeIntelService } from "./codeIntel/codeIntel.ts";
import { ReviewCacheService } from "./reviewOriginals.ts";

const BACKEND = new URL("https://backend.example.com/prefix");

const STATUS: CodeitorisStatus = {
  backendUrl: "https://backend.example.com/prefix",
  account: { state: "signed-out", endedReason: null },
  reachability: null,
  signIn: { phase: "idle" },
};

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const dispose of disposers.splice(0)) await dispose();
});

function fixture(
  scopes: ReadonlyArray<AuthEnvironmentScope>,
  backend: (url: string, init: RequestInit) => Promise<Response>,
  signedIn = true,
) {
  const ended: string[] = [];
  const session = {
    sessionId: AuthSessionId.make("test"),
    subject: "test",
    method: "bearer-access-token" as const,
    scopes,
  };
  const sent: Array<{ url: string; method: string; authorization: string | null }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init = {}) => {
    const url = String(input);
    sent.push({
      url,
      method: init.method ?? "GET",
      authorization: new Headers(init.headers).get("authorization"),
    });
    return backend(url, init);
  });
  const { handler, dispose } = HttpRouter.toWebHandler(
    routes.pipe(
      Layer.provideMerge(
        Layer.mock(CodeitorisConnection)({
          activeSession: Effect.succeed(
            signedIn
              ? { client: makeBackendClient({ baseUrl: BACKEND }), baseUrl: BACKEND, token: "tok" }
              : null,
          ),
          endSession: (reason) => Effect.sync(() => void ended.push(reason)),
          status: () => Effect.succeed(STATUS),
          startSignIn: () => Effect.succeed(STATUS),
          cancelSignIn: Effect.succeed(STATUS),
          signOut: Effect.succeed(STATUS),
          setBackendUrl: () => Effect.succeed(STATUS),
          signInReturnAddress: Effect.succeed("http://127.0.0.1/callback"),
          returnSignIn: () => Effect.succeed({ signedIn: true, message: "ok" }),
        }),
      ),
      Layer.provideMerge(
        Layer.mock(EnvironmentAuth.EnvironmentAuth)({
          authenticateHttpRequest: (request) =>
            request.headers.authorization === undefined
              ? Effect.fail(new EnvironmentAuth.ServerAuthMissingCredentialError())
              : Effect.succeed(session),
          // Accepts anything, so a test fails if a route takes the query-string ticket.
          authenticateWebSocketUpgrade: () => Effect.succeed(session),
        }),
      ),
      Layer.provideMerge(ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer))),
      Layer.provideMerge(Layer.succeed(ReviewCacheService, { cache: null })),
      Layer.provideMerge(Layer.succeed(CodeIntelService, { codeIntel: null })),
    ),
    { disableLogger: true },
  );
  disposers.push(dispose);
  return { handler, sent, ended };
}

const authed = (url: string, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { authorization: "Bearer local", ...init.headers } });
const local = (path: string, init?: RequestInit) =>
  authed(`http://t3.test/api/conditoris${path}`, init);
const proxied = (path: string, init?: RequestInit) => local(`/v1${path}`, init);

describe("Codeitoris proxy", () => {
  it("forwards a read as this machine's session and drops other headers", async () => {
    const { handler, sent } = fixture([AuthOrchestrationReadScope], async () =>
      Response.json([], { headers: { "x-request-id": "req-1", "set-cookie": "a=1" } }),
    );
    const response = await handler(proxied("/auth/sessions?limit=5"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(sent).toEqual([
      {
        url: "https://backend.example.com/prefix/v1/auth/sessions?limit=5",
        method: "GET",
        authorization: "Bearer tok",
      },
    ]);
  });

  it("sends a POST with ?method=DELETE as DELETE, and only with operate access", async () => {
    const readOnly = fixture([AuthOrchestrationReadScope], async () => new Response(null));
    const refused = await readOnly.handler(
      proxied("/auth/sessions/s1?method=DELETE", { method: "POST" }),
    );
    expect(refused.status).toBe(403);
    expect(readOnly.sent).toEqual([]);

    const operator = fixture(
      [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
      async () => new Response(null, { status: 204 }),
    );
    const response = await operator.handler(
      proxied("/auth/sessions/s1?method=DELETE", { method: "POST" }),
    );
    expect(response.status).toBe(204);
    expect(operator.sent).toMatchObject([
      { url: "https://backend.example.com/prefix/v1/auth/sessions/s1", method: "DELETE" },
    ]);
  });

  it.each(["PUT", "PATCH"])("sends a POST with ?method=%s as %s, body included", async (method) => {
    const bodies: string[] = [];
    const { handler, sent } = fixture(
      [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
      async (_url, init) => {
        bodies.push(new TextDecoder().decode(init.body as ArrayBuffer));
        return Response.json({ ok: true });
      },
    );
    const response = await handler(
      proxied(`/learnings/l1/priority?method=${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ priority: 3 }),
      }),
    );
    expect(response.status).toBe(200);
    expect(sent).toMatchObject([
      { url: "https://backend.example.com/prefix/v1/learnings/l1/priority", method },
    ]);
    expect(bodies).toEqual([JSON.stringify({ priority: 3 })]);
  });

  it("never forwards a path that leaves /v1/", async () => {
    const { handler, sent } = fixture([AuthOrchestrationReadScope], async () => new Response(""));
    const response = await handler(authed("http://t3.test/api/conditoris/v1/%2e%2e/mcp"));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(sent).toEqual([]);
  });

  it("ends the session when the backend says it is over", async () => {
    const { handler, ended } = fixture([AuthOrchestrationReadScope], async () =>
      Response.json(
        {
          status: 401,
          title: "Unauthorized",
          code: "auth.token-revoked",
          detail: "This machine was signed out.",
        },
        { status: 401, headers: { "content-type": "application/problem+json" } },
      ),
    );
    const response = await handler(proxied("/auth/sessions"));
    expect(response.status).toBe(401);
    expect(ended).toEqual(["This machine was signed out."]);
  });

  it("says so when this machine is not signed in", async () => {
    const { handler, sent } = fixture(
      [AuthOrchestrationReadScope],
      async () => new Response(""),
      false,
    );
    const response = await handler(proxied("/auth/sessions"));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "codeitoris.signed-out" });
    expect(sent).toEqual([]);
  });

  it("answers 413 for a body over 1 MiB instead of dropping it", async () => {
    const { handler, sent } = fixture(
      [AuthOrchestrationReadScope, AuthOrchestrationOperateScope],
      async () => Response.json({}),
    );
    const response = await handler(
      proxied("/auth/sessions/notices/seen", {
        method: "POST",
        body: "x".repeat(1024 * 1024 + 1),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(response.status).toBe(413);
    expect(sent).toEqual([]);
  });

  it("passes JSON through sandboxed, and refuses to pass HTML", async () => {
    const json = fixture([AuthOrchestrationReadScope], async () => Response.json([]));
    const passed = await json.handler(proxied("/auth/sessions"));
    expect(passed.status).toBe(200);
    expect(passed.headers.get("content-security-policy")).toBe("sandbox");

    const html = fixture(
      [AuthOrchestrationReadScope],
      async () =>
        new Response("<script>alert(1)</script>", { headers: { "content-type": "text/html" } }),
    );
    const refused = await html.handler(proxied("/auth/sessions"));
    expect(refused.status).toBe(502);
    expect(await refused.text()).not.toContain("<script>");
  });

  it("streams events uncompressed and marked so nothing on the way buffers them", async () => {
    const encodings: Array<string | null> = [];
    const { handler } = fixture([AuthOrchestrationReadScope], async (_url, init) => {
      encodings.push(new Headers(init.headers).get("accept-encoding"));
      return new Response("event: ready\ndata: {}\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    });
    const response = await handler(
      proxied("/board/events", { headers: { accept: "text/event-stream" } }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store, no-transform");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(await response.text()).toBe("event: ready\ndata: {}\n\n");
    expect(encodings).toEqual(["identity"]);
  });

  it("answers 502 when the backend can't be reached", async () => {
    const { handler } = fixture([AuthOrchestrationReadScope], async () => {
      throw new TypeError("fetch failed");
    });
    const response = await handler(proxied("/auth/sessions"));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "codeitoris.backend-unreachable" });
  });
});

describe("Codeitoris local routes", () => {
  const json = (body: unknown): RequestInit => ({
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

  it("reads the status with read access", async () => {
    const { handler } = fixture([AuthOrchestrationReadScope], async () => new Response(""));
    const response = await handler(local("/status"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ signIn: { phase: "idle" } });
  });

  it.each([
    ["/backend", json({ url: null })],
    ["/sign-in", { method: "POST" }],
    ["/sign-in/cancel", { method: "POST" }],
    ["/sign-in/return", json({ state: "s", result: { _tag: "Code", code: "c" } })],
    ["/sign-out", { method: "POST" }],
  ] satisfies Array<[string, RequestInit]>)(
    "needs settings access for POST %s",
    async (path, init) => {
      const reader = fixture([AuthOrchestrationReadScope], async () => new Response(""));
      expect((await reader.handler(local(path, init))).status).toBe(403);
      const admin = fixture([AuthSettingsWriteScope], async () => new Response(""));
      expect((await admin.handler(local(path, init))).status).toBe(200);
    },
  );

  it("reads git status only in a project folder or a worktree this server made", async () => {
    const { handler } = fixture([AuthFilesystemReadScope], async () => new Response(""));
    const folder = encodeURIComponent(process.cwd());
    const response = await handler(local(`/worktree?folder=${folder}`));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "codeitoris.unknown-folder" });
  });

  it.each(["--output=/tmp/x", "HEAD~1", "main", "a".repeat(39)])(
    "reads an old file only at HEAD or a full commit id, never at %s",
    async (ref) => {
      const { handler } = fixture([AuthFilesystemReadScope], async () => new Response(""));
      const folder = encodeURIComponent(process.cwd());
      const response = await handler(
        local(`/worktree/original?folder=${folder}&path=a.ts&ref=${encodeURIComponent(ref)}`),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "codeitoris.bad-ref" });
    },
  );

  it("opens a thread's session only with operate access, for a known folder", async () => {
    const body = json({ thread: "thread-1", folder: process.cwd() });
    const reader = fixture([AuthOrchestrationReadScope], async () => new Response(""));
    expect((await reader.handler(local("/session-open", body))).status).toBe(403);

    const operator = fixture([AuthOrchestrationOperateScope], async () => new Response(""));
    const unknown = await operator.handler(local("/session-open", body));
    expect(unknown.status).toBe(403);
    expect(await unknown.json()).toMatchObject({ code: "codeitoris.unknown-folder" });

    const missing = await operator.handler(local("/session-open", json({ thread: "thread-1" })));
    expect(missing.status).toBe(400);
    expect(operator.sent).toEqual([]);
  });

  it("needs file read access for the worktree", async () => {
    const { handler } = fixture([AuthOrchestrationReadScope], async () => new Response(""));
    const folder = encodeURIComponent(process.cwd());
    expect((await handler(local(`/worktree?folder=${folder}`))).status).toBe(403);
  });

  it("refuses a wsTicket in place of a credential", async () => {
    const { handler } = fixture([AuthSettingsWriteScope], async () => new Response(""));
    const response = await handler(
      new Request("http://t3.test/api/conditoris/sign-out?wsTicket=replayed", { method: "POST" }),
    );
    expect(response.status).toBe(401);
  });
});

describe("Codeitoris skills on disk", () => {
  it("compares each user skill with the file in the Claude skills folder", async () => {
    const home = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "codeitoris-skills-"));
    disposers.push(() => NodeFSP.rm(home, { recursive: true, force: true }));
    vi.stubEnv("CLAUDE_CONFIG_DIR", home);
    const skill = (name: string, target: string) => ({
      id: name,
      name,
      description: "d",
      scope: "global",
      target,
      repos: target === "user" ? [] : ["Conditoris/codeitoris"],
      version: 1,
      hash: "h",
      content: `${name} body`,
    });
    await NodeFSP.mkdir(NodePath.join(home, "skills", "kept"), { recursive: true });
    await NodeFSP.writeFile(NodePath.join(home, "skills", "kept", "SKILL.md"), "kept body");
    await NodeFSP.mkdir(NodePath.join(home, "skills", "edited"), { recursive: true });
    await NodeFSP.writeFile(NodePath.join(home, "skills", "edited", "SKILL.md"), "changed by hand");
    const { handler, sent } = fixture([AuthOrchestrationReadScope], async () =>
      Response.json([
        skill("kept", "user"),
        skill("edited", "user"),
        skill("absent", "user"),
        skill("repo-only", "worktree"),
      ]),
    );

    const response = await handler(local("/skills/disk"));

    expect(response.status).toBe(200);
    expect(sent.map((request) => request.url)).toEqual([
      "https://backend.example.com/prefix/v1/skills/sync",
    ]);
    const states = (await response.json()) as Array<{
      name: string;
      files: Array<{ state: string }>;
    }>;
    expect(states.map(({ name, files }) => [name, files.map((file) => file.state)])).toEqual([
      ["kept", ["current"]],
      ["edited", ["differs"]],
      ["absent", ["missing"]],
      ["repo-only", []],
    ]);
  });

  it("answers 401 when this machine is signed out", async () => {
    const { handler, sent } = fixture(
      [AuthOrchestrationReadScope],
      async () => Response.json([]),
      false,
    );
    expect((await handler(local("/skills/disk"))).status).toBe(401);
    expect(sent).toEqual([]);
  });
});
