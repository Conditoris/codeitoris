import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";

import { backendEndpoint, makeBackendClient, proxiedBackendPath } from "./client.ts";
import { isSessionEnded } from "./problem.ts";

const baseUrl = new URL("https://backend.example.com/prefix");

const session = {
  id: "8f0c",
  deviceLabel: "laptop",
  createdAt: "2026-12-07T10:00:00Z",
  lastUsedAt: "2026-12-07T10:05:00Z",
  member: { id: "m1", accountId: "a1", displayName: "Ada" },
  current: true,
};

interface Seen {
  url: string;
  method: string;
  authorization: string | null;
  body: string | null;
}

function fakeFetch(respond: (request: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const request = {
      url: String(input),
      method: init?.method ?? "GET",
      authorization: headers.get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    };
    seen.push(request);
    return respond(request);
  };
  return { fetch: fetch as typeof globalThis.fetch, seen };
}

const problem = (status: number, code: string, detail: string, extra: object = {}) =>
  new Response(JSON.stringify({ title: "Problem", status, code, detail, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

describe("backendEndpoint", () => {
  it("keeps the address's path prefix", () => {
    expect(backendEndpoint(baseUrl, "/v1/auth/sessions").href).toBe(
      "https://backend.example.com/prefix/v1/auth/sessions",
    );
    expect(backendEndpoint(new URL("https://b.example.com/"), "/mcp").href).toBe(
      "https://b.example.com/mcp",
    );
  });
});

describe("proxiedBackendPath", () => {
  it("keeps plain paths under /v1/ and refuses any that resolve elsewhere", () => {
    expect(proxiedBackendPath("/v1/auth/sessions")).toBe("/v1/auth/sessions");
    expect(proxiedBackendPath("/v1/../mcp")).toBeNull();
    expect(proxiedBackendPath("/v1/%2e%2e/mcp")).toBeNull();
    expect(proxiedBackendPath("/v1/./auth")).toBeNull();
    expect(proxiedBackendPath("/health/ready")).toBeNull();
  });
});

describe("makeBackendClient", () => {
  it.effect("sends the session token and decodes the answer", () =>
    Effect.gen(function* () {
      const { fetch, seen } = fakeFetch(() => Response.json(session));
      const client = makeBackendClient({ baseUrl, token: "tok", fetch });
      const result = yield* Effect.result(client.currentSession());
      expect(result._tag).toBe("Success");
      expect(seen[0]).toMatchObject({
        url: "https://backend.example.com/prefix/v1/auth/sessions/current",
        authorization: "Bearer tok",
      });
    }),
  );

  it.effect("posts the code exchange without a token", () =>
    Effect.gen(function* () {
      const { fetch, seen } = fakeFetch(() =>
        Response.json({ token: "new", session }, { status: 201 }),
      );
      const client = makeBackendClient({ baseUrl, fetch });
      const result = yield* Effect.result(
        client.signIn({
          code: "c",
          codeVerifier: "v".repeat(43),
          redirectUri: "http://127.0.0.1:5000/callback",
          deviceLabel: "laptop",
        }),
      );
      expect(result._tag === "Success" && result.success.token).toBe("new");
      expect(seen[0]?.authorization).toBeNull();
      expect(JSON.parse(seen[0]?.body ?? "{}")).toMatchObject({ code: "c", deviceLabel: "laptop" });
    }),
  );

  it.effect("turns a problem response into a BackendProblem with its cause", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() =>
        problem(
          401,
          "auth.token-revoked",
          "This session was signed out: lost laptop. Sign in again.",
          {
            request_id: "req-1",
          },
        ),
      );
      const result = yield* Effect.result(
        makeBackendClient({ baseUrl, token: "t", fetch }).sessions(),
      );
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure).toMatchObject({
        _tag: "BackendProblem",
        status: 401,
        code: "auth.token-revoked",
        requestId: "req-1",
      });
      expect(result.failure.message).toBe(
        "This session was signed out: lost laptop. Sign in again.",
      );
      expect(isSessionEnded(result.failure)).toBe(true);
    }),
  );

  it.effect("names every field of a validation problem", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() =>
        problem(422, "request.validation-failed", "Some fields are wrong.", {
          errors: [{ field: "deviceLabel", message: "Name this machine in 1 to 100 characters." }],
        }),
      );
      const result = yield* Effect.result(
        makeBackendClient({ baseUrl, fetch }).signIn({
          code: "c",
          codeVerifier: "v",
          redirectUri: "x",
          deviceLabel: "",
        }),
      );
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure.message).toBe(
        "Some fields are wrong. Name this machine in 1 to 100 characters.",
      );
    }),
  );

  it.effect("does not count a refused sign-in code as an ended session", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() => problem(401, "auth.code-rejected", "Start again."));
      const result = yield* Effect.result(
        makeBackendClient({ baseUrl, fetch }).signIn({
          code: "c",
          codeVerifier: "v",
          redirectUri: "x",
          deviceLabel: "d",
        }),
      );
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(isSessionEnded(result.failure)).toBe(false);
    }),
  );

  it.effect("reports a refused connection as unreachable", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
      const result = yield* Effect.result(makeBackendClient({ baseUrl, fetch }).health());
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure).toMatchObject({ _tag: "BackendUnreachable", reason: "network" });
      expect(result.failure.message).toBe(
        "Can't reach the Conditoris backend at https://backend.example.com/prefix.",
      );
    }),
  );

  it.effect("reports a gateway error page as unreachable, not as a broken backend", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() => new Response("<html>Bad Gateway</html>", { status: 502 }));
      const result = yield* Effect.result(makeBackendClient({ baseUrl, fetch }).health());
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure).toMatchObject({ _tag: "BackendUnreachable", reason: "gateway" });
    }),
  );

  it.effect("gives up after the timeout", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() => new Promise<Response>(() => undefined));
      const slowFetch: typeof globalThis.fetch = (input, init) =>
        new Promise((resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          void fetch(input, init).then(resolve);
        });
      const result = yield* Effect.result(
        makeBackendClient({ baseUrl, fetch: slowFetch, timeoutMs: 20 }).health(),
      );
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure).toMatchObject({ _tag: "BackendUnreachable", reason: "timeout" });
    }),
  );

  it.effect("rejects an answer that is not the documented shape", () =>
    Effect.gen(function* () {
      const { fetch } = fakeFetch(() => Response.json({ hello: "world" }));
      const result = yield* Effect.result(
        makeBackendClient({ baseUrl, token: "t", fetch }).currentSession(),
      );
      if (result._tag !== "Failure") throw new Error("expected a failure");
      expect(result.failure._tag).toBe("BackendResponseInvalid");
    }),
  );
});
