import { makeBackendClient } from "@conditoris/client/client";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  type AuthEnvironmentScope,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpRouter } from "effect/http";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { CodeitorisConnection } from "./CodeitorisConnection.ts";
import { routes } from "./codeitorisHttp.ts";

const BACKEND = new URL("https://backend.example.com/prefix");

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dispose of disposers.splice(0)) await dispose();
});

function fixture(
  scopes: ReadonlyArray<AuthEnvironmentScope>,
  backend: (url: string, init: RequestInit) => Promise<Response>,
  signedIn = true,
) {
  const ended: string[] = [];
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
        }),
      ),
      Layer.provideMerge(
        Layer.mock(EnvironmentAuth.EnvironmentAuth)({
          authenticateWebSocketUpgrade: () =>
            Effect.succeed({
              sessionId: AuthSessionId.make("test"),
              subject: "test",
              method: "bearer-access-token",
              scopes,
            }),
        }),
      ),
    ),
    { disableLogger: true },
  );
  disposers.push(dispose);
  return { handler, sent, ended };
}

const proxied = (path: string, init?: RequestInit) =>
  new Request(`http://t3.test/api/conditoris/v1${path}`, init);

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

  it("never forwards a path that leaves /v1/", async () => {
    const { handler, sent } = fixture([AuthOrchestrationReadScope], async () => new Response(""));
    const response = await handler(new Request("http://t3.test/api/conditoris/v1/%2e%2e/mcp"));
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

  it("answers 502 when the backend can't be reached", async () => {
    const { handler } = fixture([AuthOrchestrationReadScope], async () => {
      throw new TypeError("fetch failed");
    });
    const response = await handler(proxied("/auth/sessions"));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: "codeitoris.backend-unreachable" });
  });
});
