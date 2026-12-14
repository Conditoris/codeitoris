// @effect-diagnostics globalFetch:off globalFetchInEffect:off - The test plays the browser, which reaches the loopback listener over real HTTP.
// @effect-diagnostics nodeBuiltinImport:off - A plain Node server holds a port to make it busy.
import * as NodeNet from "node:net";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import { CODEITORIS_MCP_SERVER } from "@conditoris/client/localApi";
import { randomToken } from "@conditoris/client/pkce";

import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettings from "../serverSettings.ts";
import { CodeitorisConnection, layer as connectionLayer } from "./CodeitorisConnection.ts";
import { CodeitorisStore, layerMemory, type PendingRevoke } from "./CodeitorisStore.ts";

const BACKEND = "https://backend.example.com";

interface Hold {
  readonly reached: () => void;
  readonly release: Promise<void>;
}

interface StubBackend {
  down?: boolean;
  signInRoute?: boolean;
  rejectCode?: boolean;
  revoked?: boolean;
  /** Answers a sign-out as if the session were already gone. */
  forgotSession?: boolean;
  /** Holds the answer to a session check until the test lets it go. */
  holdSessionCheck?: Hold;
  /** Holds the answer to the code exchange until the test lets it go. */
  holdExchange?: Hold;
  /** Holds the answer to the first sign-out until the test lets it go. */
  holdFirstRevoke?: Hold | undefined;
  redirectUri?: string;
}

const session = (code: string) => ({
  id: "s-1",
  deviceLabel: "test machine",
  createdAt: "2026-12-07T10:00:00Z",
  lastUsedAt: "2026-12-07T10:00:00Z",
  member: { id: "m-1", accountId: "a-1", displayName: code === "ada" ? "Ada" : "Someone" },
});

const problem = (status: number, code: string, detail: string) =>
  Response.json({ title: "Problem", status, code, detail }, { status });

/** The backend's sign-in routes, as the README describes them. */
function stubBackend(stub: StubBackend) {
  const calls: string[] = [];
  const exchangedRedirects: string[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}`);
    if (stub.down) throw new TypeError("fetch failed");
    const route = `${method} ${url.pathname}`;
    if (route === "GET /health/ready") return new Response(null, { status: 200 });
    if (route === "GET /v1/auth/sign-in") {
      if (stub.signInRoute === false)
        return problem(401, "auth.unauthenticated", "Send a session.");
      return Response.json({
        authorizeUrl: "https://platform.example.com/oauth/authorize",
        tokenUrl: "https://platform.example.com/oauth/token",
        clientId: "client-1",
        scopes: ["openid", "links"],
        redirectUri: stub.redirectUri ?? "http://127.0.0.1/callback",
      });
    }
    if (route === "POST /v1/auth/sessions") {
      const body = JSON.parse(String(init?.body)) as { code: string; redirectUri: string };
      exchangedRedirects.push(body.redirectUri);
      if (stub.holdExchange) {
        stub.holdExchange.reached();
        await stub.holdExchange.release;
      }
      if (stub.rejectCode) return problem(401, "auth.code-rejected", "The code expired.");
      return Response.json(
        { token: `token-${body.code}`, session: session(body.code) },
        { status: 201 },
      );
    }
    if (route === "GET /v1/auth/sessions/current") {
      if (stub.holdSessionCheck) {
        stub.holdSessionCheck.reached();
        await stub.holdSessionCheck.release;
      }
      if (stub.revoked) {
        return problem(
          401,
          "auth.token-revoked",
          "This session was signed out: lost laptop. Sign in again.",
        );
      }
      return Response.json({ ...session("ada"), current: true });
    }
    if (route === "DELETE /v1/auth/sessions/current") {
      const hold = stub.holdFirstRevoke;
      if (hold) {
        stub.holdFirstRevoke = undefined;
        hold.reached();
        await hold.release;
      }
      if (stub.forgotSession) return problem(401, "auth.token-unknown", "Unknown session.");
      return new Response(null, { status: 204 });
    }
    return problem(401, "auth.unauthenticated", "Unknown path.");
  };
  return { fetch: fetch as typeof globalThis.fetch, calls, exchangedRedirects };
}

const testLayer = (
  stub: StubBackend,
  store: Parameters<typeof layerMemory>[0] = { backendUrl: BACKEND },
  options: { callbackTimeout?: number; loopbackPort?: number } = {},
) => {
  const backend = stubBackend(stub);
  // The connection retries sign-outs in the background; tests wait on what it saves.
  const saved: Array<ReadonlyArray<PendingRevoke>> = [];
  const waiters: Array<() => void> = [];
  const watchedStore = Layer.effect(
    CodeitorisStore,
    Effect.gen(function* () {
      const inner = yield* CodeitorisStore;
      return CodeitorisStore.of({
        ...inner,
        writePendingRevokes: (pending) =>
          inner.writePendingRevokes(pending).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                saved.push(pending);
                for (const wake of waiters.splice(0)) wake();
              }),
            ),
          ),
      });
    }),
  ).pipe(Layer.provide(layerMemory(store)));
  const savedRevokes = (until: (pending: ReadonlyArray<PendingRevoke>) => boolean) =>
    Effect.promise(async () => {
      while (!saved.some(until)) await new Promise<void>((wake) => waiters.push(wake));
    });
  return {
    backend,
    savedRevokes,
    layer: connectionLayer({
      fetch: backend.fetch,
      deviceLabel: "test machine",
      ...(options.callbackTimeout === undefined
        ? {}
        : { callbackTimeout: options.callbackTimeout }),
      ...(options.loopbackPort === undefined ? {} : { loopbackPort: options.loopbackPort }),
    }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          watchedStore,
          ServerSettings.ServerSettingsService.layerTest(),
          NodeServices.layer,
          // No test here starts a thread, so nothing opens a backend session.
          Layer.mock(ProcessRunner.ProcessRunner, {}),
        ),
      ),
    ),
  };
};

/** Plays the browser: follows the platform's redirect back to the loopback listener. */
const returnFromBrowser = (authorizeUrl: string, params: Record<string, string>) =>
  Effect.promise(async () => {
    const authorize = new URL(authorizeUrl);
    const redirect = new URL(authorize.searchParams.get("redirect_uri")!);
    redirect.searchParams.set("state", authorize.searchParams.get("state")!);
    for (const [key, value] of Object.entries(params)) redirect.searchParams.set(key, value);
    const response = await fetch(redirect);
    return { status: response.status, html: await response.text() };
  });

const startAndWait = Effect.gen(function* () {
  const connection = yield* CodeitorisConnection;
  const started = yield* connection.startSignIn();
  assert.strictEqual(started.signIn.phase, "waiting");
  return started.signIn.phase === "waiting" ? started.signIn.authorizeUrl : "";
});

const mcpEntry = Effect.flatMap(ServerSettings.ServerSettingsService, (settings) =>
  Effect.map(settings.getSettings, (current) => current.mcpServers[CODEITORIS_MCP_SERVER]),
);

describe("CodeitorisConnection", () => {
  it.live("starts empty when no backend is set", () => {
    const { layer } = testLayer({}, { backendUrl: null });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).status();
      assert.deepStrictEqual(status, {
        backendUrl: null,
        account: { state: "no-backend" },
        reachability: null,
        signIn: { phase: "idle" },
      });
    }).pipe(Effect.provide(layer));
  });

  it.live("refuses an address that is not https, and names the problem", () => {
    const { layer } = testLayer({}, { backendUrl: null });
    return Effect.gen(function* () {
      const error = yield* Effect.flip(
        (yield* CodeitorisConnection).setBackendUrl("http://backend.example.com"),
      );
      assert.strictEqual(error.status, 422);
      assert.include(error.detail, "must use https");
    }).pipe(Effect.provide(layer));
  });

  it.live("says when the backend is unreachable", () => {
    const { layer } = testLayer({ down: true });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(status.reachability?.reachable, false);
      assert.include(
        status.reachability?.reachable === false ? status.reachability.message : "",
        "Can't reach the Conditoris backend at https://backend.example.com",
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("signs in through the loopback listener and writes the MCP entry", () => {
    const { layer, backend } = testLayer({});
    return Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      const authorizeUrl = yield* startAndWait;
      const authorize = new URL(authorizeUrl);
      assert.strictEqual(
        authorize.origin + authorize.pathname,
        "https://platform.example.com/oauth/authorize",
      );
      assert.match(
        authorize.searchParams.get("redirect_uri")!,
        /^http:\/\/127\.0\.0\.1:\d+\/callback$/,
      );
      assert.strictEqual(authorize.searchParams.get("code_challenge_method"), "S256");

      // A second click while the browser is open keeps the same attempt.
      const again = yield* connection.startSignIn();
      assert.strictEqual(
        again.signIn.phase === "waiting" && again.signIn.authorizeUrl,
        authorizeUrl,
      );

      const page = yield* returnFromBrowser(authorizeUrl, { code: "ada" });
      assert.strictEqual(page.status, 200);
      assert.include(page.html, "Signed in as Ada");

      const status = yield* connection.status();
      assert.strictEqual(status.account.state, "signed-in");
      assert.deepStrictEqual(status.signIn, { phase: "idle" });
      assert.strictEqual(yield* (yield* CodeitorisStore).readToken, "token-ada");

      const entry = yield* mcpEntry;
      assert.strictEqual(entry?.transport.type === "http" && entry.transport.url, `${BACKEND}/mcp`);
      assert.include(backend.calls, "POST /v1/auth/sessions");
    }).pipe(Effect.provide(layer));
  });

  it.live("says the code expired when the backend refuses it", () => {
    const { layer } = testLayer({ rejectCode: true });
    return Effect.gen(function* () {
      const page = yield* returnFromBrowser(yield* startAndWait, { code: "old" });
      assert.include(page.html, "expired");
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(status.signIn.phase === "failed" && status.signIn.reason, "code-rejected");
      assert.strictEqual(status.account.state, "signed-out");
    }).pipe(Effect.provide(layer));
  });

  it.live("says the sign-in was declined", () => {
    const { layer } = testLayer({});
    return Effect.gen(function* () {
      const page = yield* returnFromBrowser(yield* startAndWait, { error: "access_denied" });
      assert.include(page.html, "declined");
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(status.signIn.phase === "failed" && status.signIn.reason, "denied");
    }).pipe(Effect.provide(layer));
  });

  it.live("ignores a callback from an earlier attempt", () => {
    const { layer } = testLayer({});
    return Effect.gen(function* () {
      const authorizeUrl = new URL(yield* startAndWait);
      authorizeUrl.searchParams.set("state", "stale");
      const page = yield* returnFromBrowser(authorizeUrl.href, { code: "ada" });
      assert.strictEqual(page.status, 400);
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(status.signIn.phase, "waiting");
    }).pipe(Effect.provide(layer));
  });

  it.effect("gives up when the browser tab never comes back", () => {
    const { layer } = testLayer({}, undefined, { callbackTimeout: 300_000 });
    return Effect.gen(function* () {
      yield* startAndWait;
      yield* TestClock.adjust("5 minutes");
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(
        status.signIn.phase === "failed" && status.signIn.reason,
        "browser-timeout",
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("lets the person cancel and start again", () => {
    const { layer } = testLayer({});
    return Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      const first = yield* startAndWait;
      const cancelled = yield* connection.cancelSignIn;
      assert.deepStrictEqual(cancelled.signIn, { phase: "idle" });
      const second = yield* startAndWait;
      assert.notStrictEqual(second, first);
    }).pipe(Effect.provide(layer));
  });

  it.live("reports a busy loopback port", () => {
    return Effect.acquireUseRelease(
      Effect.promise(
        () =>
          new Promise<NodeNet.Server>((resolve) => {
            const server = NodeNet.createServer();
            server.listen(0, "127.0.0.1", () => resolve(server));
          }),
      ),
      (busy) => {
        const port = (busy.address() as NodeNet.AddressInfo).port;
        const { layer } = testLayer({}, undefined, { loopbackPort: port });
        return Effect.gen(function* () {
          const status = yield* (yield* CodeitorisConnection).startSignIn();
          assert.strictEqual(
            status.signIn.phase === "failed" && status.signIn.reason,
            "port-unavailable",
          );
          assert.include(
            status.signIn.phase === "failed" ? status.signIn.message : "",
            `Port ${port} is already in use`,
          );
        }).pipe(Effect.provide(layer));
      },
      (busy) => Effect.promise(() => new Promise<void>((resolve) => busy.close(() => resolve()))),
    );
  });

  it.live("says when the backend is down at sign-in", () => {
    const { layer } = testLayer({ down: true });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).startSignIn();
      assert.strictEqual(
        status.signIn.phase === "failed" && status.signIn.reason,
        "backend-unreachable",
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("sends back exactly the host and path the backend named, with its own port", () => {
    const { layer, backend } = testLayer({ redirectUri: "http://[::1]/oauth/done" });
    return Effect.gen(function* () {
      const authorizeUrl = yield* startAndWait;
      const redirectUri = new URL(authorizeUrl).searchParams.get("redirect_uri")!;
      assert.match(redirectUri, /^http:\/\/\[::1\]:[1-9]\d*\/oauth\/done$/);
      const page = yield* returnFromBrowser(authorizeUrl, { code: "ada" });
      assert.strictEqual(page.status, 200);
      assert.deepStrictEqual(backend.exchangedRedirects, [redirectUri]);
    }).pipe(Effect.provide(layer));
  });

  it.live("uses 127.0.0.1 and /callback when the backend names them", () => {
    const { layer } = testLayer({});
    return Effect.gen(function* () {
      const authorizeUrl = yield* startAndWait;
      const redirectUri = new URL(authorizeUrl).searchParams.get("redirect_uri")!;
      assert.match(redirectUri, /^http:\/\/127\.0\.0\.1:[1-9]\d*\/callback$/);
    }).pipe(Effect.provide(layer));
  });

  it.live("refuses a return address that is not on this machine", () => {
    const { layer } = testLayer({ redirectUri: "https://example.com/callback" });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).startSignIn();
      assert.deepStrictEqual(
        status.signIn.phase === "failed" && [status.signIn.reason, status.signIn.message],
        [
          "backend-error",
          "The backend's sign-in return address is not on this machine, so Codeitoris will not use it.",
        ],
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("says when the backend has no browser sign-in route", () => {
    const { layer } = testLayer({ signInRoute: false });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).startSignIn();
      assert.strictEqual(
        status.signIn.phase === "failed" && status.signIn.reason,
        "sign-in-unsupported",
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("returns to sign-in with the reason when the backend ends the session", () => {
    const { layer } = testLayer({ revoked: true }, { backendUrl: BACKEND, token: "token-ada" });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).status();
      assert.deepStrictEqual(status.account, {
        state: "signed-out",
        endedReason: "This session was signed out: lost laptop. Sign in again.",
      });
      assert.isNull(yield* (yield* CodeitorisStore).readToken);
      assert.isUndefined(yield* mcpEntry);
    }).pipe(Effect.provide(layer));
  });

  it.live("refuses to sign in again while signed in", () => {
    const { layer, backend } = testLayer({}, { backendUrl: BACKEND, token: "token-ada" });
    return Effect.gen(function* () {
      const error = yield* Effect.flip((yield* CodeitorisConnection).startSignIn());
      assert.strictEqual(error.code, "codeitoris.signed-in");
      assert.notInclude(backend.calls, "GET /v1/auth/sign-in");
    }).pipe(Effect.provide(layer));
  });

  it.live("keeps a newer session when the backend ends an older one", () => {
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const { layer } = testLayer(
      { revoked: true, holdSessionCheck: { reached: reached.resolve, release: release.promise } },
      { backendUrl: BACKEND, token: "token-old" },
    );
    return Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      const store = yield* CodeitorisStore;
      const probe = yield* Effect.forkChild(connection.status({ refresh: true }));
      yield* Effect.promise(() => reached.promise);
      // The person signed in again while the old token's check was on its way back.
      yield* store.writeToken("token-new");
      release.resolve();
      yield* Fiber.join(probe);
      assert.strictEqual(yield* store.readToken, "token-new");

      yield* connection.endSession("Signed out elsewhere.", "token-old");
      assert.strictEqual(yield* store.readToken, "token-new");
      yield* connection.endSession("Signed out elsewhere.", "token-new");
      assert.isNull(yield* store.readToken);
    }).pipe(Effect.provide(layer));
  });

  it.live("keeps the task a new thread joins in the store, so a restart still has it", () => {
    const { layer } = testLayer(
      { down: true },
      { backendUrl: BACKEND, threadTasks: [{ thread: "thread-0", taskId: "task-0", at: 0 }] },
    );
    return Effect.gen(function* () {
      yield* (yield* CodeitorisConnection).rememberThreadTask("thread-1", "task-1");
      const stored = yield* (yield* CodeitorisStore).readThreadTasks;
      // The hour-old entry from before is dropped as it is rewritten.
      assert.deepStrictEqual(
        stored.map(({ thread, taskId }) => ({ thread, taskId })),
        [{ thread: "thread-1", taskId: "task-1" }],
      );
    }).pipe(Effect.provide(layer));
  });

  it.live("keeps the session when the backend is only unreachable", () => {
    const { layer } = testLayer({ down: true }, { backendUrl: BACKEND, token: "token-ada" });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).status();
      assert.strictEqual(status.account.state, "signed-in");
      assert.strictEqual(status.reachability?.reachable, false);
      assert.strictEqual(yield* (yield* CodeitorisStore).readToken, "token-ada");
    }).pipe(Effect.provide(layer));
  });

  const pendingRevokes = Effect.gen(function* () {
    return yield* (yield* CodeitorisStore).readPendingRevokes;
  });
  // Far ahead, so the queued sign-out never looks too old to retry.
  const RECENT = "2100-01-01T00:00:00Z";
  const QUEUED = { backendUrl: `${BACKEND}/`, token: "token-old", queuedAt: RECENT, attempts: 0 };
  const owed = (pending: ReadonlyArray<PendingRevoke>) =>
    pending.map(({ token, attempts }) => ({ token, attempts }));

  it.live("owes the backend the sign-out while it is down and sends it once it answers", () => {
    const stub: StubBackend = { down: true };
    const { layer, backend, savedRevokes } = testLayer(stub, {
      backendUrl: BACKEND,
      token: "token-ada",
    });
    return Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      const status = yield* connection.signOut;
      assert.strictEqual(status.account.state, "signed-out");
      assert.isNull(yield* (yield* CodeitorisStore).readToken);
      assert.deepStrictEqual(owed(yield* pendingRevokes), [{ token: "token-ada", attempts: 0 }]);

      stub.down = false;
      yield* connection.status({ refresh: true });
      yield* savedRevokes((pending) => pending.length === 0);
      assert.deepStrictEqual(yield* pendingRevokes, []);
      assert.include(backend.calls, "DELETE /v1/auth/sessions/current");
    }).pipe(Effect.provide(layer));
  });

  it.live("sends the sign-outs it still owes when it starts", () => {
    const { layer, backend, savedRevokes } = testLayer(
      {},
      { backendUrl: BACKEND, pendingRevokes: [QUEUED] },
    );
    return Effect.gen(function* () {
      yield* CodeitorisConnection;
      yield* savedRevokes((pending) => pending.length === 0);
      assert.deepStrictEqual(yield* pendingRevokes, []);
      assert.include(backend.calls, "DELETE /v1/auth/sessions/current");
    }).pipe(Effect.provide(layer));
  });

  it.live("stops owing a sign-out when the backend has already forgotten the session", () => {
    const { layer, savedRevokes } = testLayer(
      { forgotSession: true },
      { backendUrl: BACKEND, pendingRevokes: [QUEUED] },
    );
    return Effect.gen(function* () {
      yield* CodeitorisConnection;
      yield* savedRevokes((pending) => pending.length === 0);
      assert.deepStrictEqual(yield* pendingRevokes, []);
    }).pipe(Effect.provide(layer));
  });

  it.live("keeps owing a sign-out while the backend stays down", () => {
    const { layer, savedRevokes } = testLayer(
      { down: true },
      { backendUrl: BACKEND, token: "token-ada", pendingRevokes: [QUEUED] },
    );
    return Effect.gen(function* () {
      yield* (yield* CodeitorisConnection).signOut;
      yield* savedRevokes((pending) =>
        pending.some((revocation) => revocation.token === "token-old" && revocation.attempts === 1),
      );
      const pending = yield* pendingRevokes;
      assert.deepStrictEqual(
        pending.map((revocation) => revocation.token),
        ["token-old", "token-ada"],
      );
      assert.isAtLeast(pending[0]!.attempts, 1);
    }).pipe(Effect.provide(layer));
  });

  it.live("signs out without waiting for sign-outs it still owes", () => {
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const { layer, savedRevokes } = testLayer(
      { holdFirstRevoke: { reached: reached.resolve, release: release.promise } },
      { backendUrl: BACKEND, token: "token-ada", pendingRevokes: [QUEUED] },
    );
    return Effect.gen(function* () {
      const connection = yield* CodeitorisConnection;
      yield* Effect.promise(() => reached.promise);
      // The start-up retry is still waiting on the backend.
      const status = yield* connection.signOut;
      assert.strictEqual(status.account.state, "signed-out");
      release.resolve();
      yield* savedRevokes((pending) => pending.length === 0);
    }).pipe(Effect.provide(layer));
  });

  it.live.each([
    { when: "after too many tries", stale: { ...QUEUED, attempts: 50 } },
    { when: "after a month", stale: { ...QUEUED, queuedAt: "2000-01-01T00:00:00Z" } },
  ])("gives up on a sign-out $when", ({ stale }) => {
    const { layer, backend, savedRevokes } = testLayer(
      { down: true },
      { backendUrl: BACKEND, pendingRevokes: [stale] },
    );
    return Effect.gen(function* () {
      yield* CodeitorisConnection;
      yield* savedRevokes((pending) => pending.length === 0);
      assert.notInclude(backend.calls, "DELETE /v1/auth/sessions/current");
    }).pipe(Effect.provide(layer));
  });

  it.live("signs out on a new backend address", () => {
    const { layer, backend } = testLayer({}, { backendUrl: BACKEND, token: "token-ada" });
    return Effect.gen(function* () {
      const status = yield* (yield* CodeitorisConnection).setBackendUrl(
        "https://other.example.com/",
      );
      assert.strictEqual(status.backendUrl, "https://other.example.com");
      assert.deepStrictEqual(status.account, { state: "signed-out", endedReason: null });
      assert.include(backend.calls, "DELETE /v1/auth/sessions/current");
    }).pipe(Effect.provide(layer));
  });

  describe("when the desktop app listens for the browser", () => {
    const returnTo = (redirectUri = "http://127.0.0.1:53682/callback") => ({
      redirectUri,
      state: randomToken(16),
    });

    it.live("hands the code to the backend with the desktop's address and state", () => {
      const { layer, backend } = testLayer({});
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        const desktop = returnTo();
        const started = yield* connection.startSignIn(desktop);
        assert.strictEqual(started.signIn.phase, "waiting");
        const authorize = new URL(
          started.signIn.phase === "waiting" ? started.signIn.authorizeUrl : "",
        );
        assert.strictEqual(authorize.searchParams.get("redirect_uri"), desktop.redirectUri);
        assert.strictEqual(authorize.searchParams.get("state"), desktop.state);

        const outcome = yield* connection.returnSignIn({
          state: desktop.state,
          result: { _tag: "Code", code: "ada" },
        });
        assert.isTrue(outcome.signedIn);
        assert.deepStrictEqual(backend.exchangedRedirects, [desktop.redirectUri]);
        assert.strictEqual(yield* (yield* CodeitorisStore).readToken, "token-ada");
      }).pipe(Effect.provide(layer));
    });

    it.live("refuses an address other than the one the backend named", () => {
      const { layer } = testLayer({ redirectUri: "http://127.0.0.1:53682/callback" });
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        for (const redirectUri of [
          "http://[::1]:53682/callback",
          "http://127.0.0.1:53683/callback",
          "http://127.0.0.1:53682/other",
          "http://127.0.0.1/callback",
          "https://attacker.example.com:53682/callback",
        ]) {
          const error = yield* Effect.flip(connection.startSignIn(returnTo(redirectUri)));
          assert.strictEqual(error.code, "codeitoris.bad-return-address", redirectUri);
        }
        const status = yield* connection.status();
        assert.strictEqual(status.signIn.phase, "idle");
      }).pipe(Effect.provide(layer));
    });

    it.live("refuses a state too short to be unguessable", () => {
      const { layer } = testLayer({});
      return Effect.gen(function* () {
        const error = yield* Effect.flip(
          (yield* CodeitorisConnection).startSignIn({
            redirectUri: "http://127.0.0.1:53682/callback",
            state: "abc",
          }),
        );
        assert.strictEqual(error.code, "codeitoris.bad-return-address");
      }).pipe(Effect.provide(layer));
    });

    it.live("takes one handoff, and only for the open attempt", () => {
      const { layer, backend } = testLayer({});
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        const desktop = returnTo();
        yield* connection.startSignIn(desktop);
        const stranger = yield* Effect.flip(
          connection.returnSignIn({
            state: randomToken(16),
            result: { _tag: "Code", code: "mallory" },
          }),
        );
        assert.strictEqual(stranger.code, "codeitoris.sign-in-not-waiting");

        yield* connection.returnSignIn({
          state: desktop.state,
          result: { _tag: "Code", code: "ada" },
        });
        const replay = yield* Effect.flip(
          connection.returnSignIn({ state: desktop.state, result: { _tag: "Code", code: "ada" } }),
        );
        assert.strictEqual(replay.code, "codeitoris.sign-in-not-waiting");
        assert.deepStrictEqual(backend.exchangedRedirects, [desktop.redirectUri]);
      }).pipe(Effect.provide(layer));
    });

    it.live("keeps a session the backend issued while the person cancelled", () => {
      const reached = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const { layer } = testLayer({
        holdExchange: { reached: reached.resolve, release: release.promise },
      });
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        const desktop = returnTo();
        yield* connection.startSignIn(desktop);
        yield* Effect.forkChild(
          connection.returnSignIn({ state: desktop.state, result: { _tag: "Code", code: "ada" } }),
        );
        yield* Effect.promise(() => reached.promise);
        const cancel = yield* Effect.forkChild(connection.cancelSignIn);
        release.resolve();
        yield* Fiber.join(cancel);
        assert.strictEqual(yield* (yield* CodeitorisStore).readToken, "token-ada");
      }).pipe(Effect.provide(layer));
    });

    it.effect("can still cancel an attempt started after one timed out", () => {
      const { layer } = testLayer({}, undefined, { callbackTimeout: 300_000 });
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        yield* connection.startSignIn(returnTo());
        yield* TestClock.adjust("5 minutes");
        const later = returnTo();
        assert.strictEqual((yield* connection.startSignIn(later)).signIn.phase, "waiting");
        yield* connection.cancelSignIn;
        const refused = yield* Effect.flip(
          connection.returnSignIn({ state: later.state, result: { _tag: "Code", code: "ada" } }),
        );
        assert.strictEqual(refused.code, "codeitoris.sign-in-not-waiting");
      }).pipe(Effect.provide(layer));
    });

    it.live("says the sign-in was declined", () => {
      const { layer } = testLayer({});
      return Effect.gen(function* () {
        const connection = yield* CodeitorisConnection;
        const desktop = returnTo();
        yield* connection.startSignIn(desktop);
        const outcome = yield* connection.returnSignIn({
          state: desktop.state,
          result: { _tag: "Refused", error: "access_denied", description: null },
        });
        assert.isFalse(outcome.signedIn);
        const status = yield* connection.status();
        assert.strictEqual(status.signIn.phase === "failed" && status.signIn.reason, "denied");
      }).pipe(Effect.provide(layer));
    });

    it.live("names the backend's return address for the desktop to listen on", () => {
      const { layer } = testLayer({ redirectUri: "http://[::1]/oauth/done" });
      return Effect.gen(function* () {
        assert.strictEqual(
          yield* (yield* CodeitorisConnection).signInReturnAddress,
          "http://[::1]/oauth/done",
        );
      }).pipe(Effect.provide(layer));
    });
  });
});
