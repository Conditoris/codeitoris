// @effect-diagnostics globalFetch:off globalFetchInEffect:off - The test plays the browser, which reaches the listener over real HTTP.
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import { awaitSignInReturn, finishSignInReturn, openSignInReturn } from "./signInReturn.ts";

const browserReturns = (redirectUri: string, params: Record<string, string>) =>
  Effect.promise(async () => {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await fetch(url);
    return { status: response.status, html: await response.text() };
  });

describe("the desktop's sign-in return listener", () => {
  it.live("listens where the backend named, and hands back the code for its state", () =>
    Effect.gen(function* () {
      const opened = yield* openSignInReturn("http://127.0.0.1/callback");
      assert.match(opened.redirectUri, /^http:\/\/127\.0\.0\.1:[1-9]\d*\/callback$/);

      const stranger = yield* browserReturns(opened.redirectUri, { state: "other", code: "x" });
      assert.strictEqual(stranger.status, 400);

      const page = yield* Effect.forkChild(
        browserReturns(opened.redirectUri, { state: opened.state, code: "ada" }),
      );
      const result = yield* awaitSignInReturn(opened.state);
      assert.deepStrictEqual(result, { _tag: "Code", code: "ada" });

      yield* finishSignInReturn({
        state: opened.state,
        outcome: { signedIn: true, message: "Signed in as Ada." },
      });
      const shown = yield* Fiber.join(page);
      assert.include(shown.html, "Signed in as Ada.");

      const closed = yield* Effect.flip(awaitSignInReturn(opened.state));
      assert.include(closed.message, "no longer waiting");
    }),
  );

  it.live("refuses a return address that is not on this machine", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(openSignInReturn("http://localhost:53682/callback"));
      assert.include(error.message, "not on this machine");
    }),
  );

  it.live("closes the earlier listener when a new sign-in starts", () =>
    Effect.gen(function* () {
      const first = yield* openSignInReturn("http://127.0.0.1/callback");
      const second = yield* openSignInReturn("http://127.0.0.1/callback");
      const stale = yield* Effect.flip(awaitSignInReturn(first.state));
      assert.include(stale.message, "no longer waiting");
      yield* finishSignInReturn({ state: second.state, outcome: null });
    }),
  );
});
