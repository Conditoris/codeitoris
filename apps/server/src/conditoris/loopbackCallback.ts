// @effect-diagnostics nodeBuiltinImport:off - The browser's sign-in redirect lands on a Node HTTP listener.
import * as NodeHttp from "node:http";

import type { LoopbackRedirect } from "@conditoris/client/pkce";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

/** What the browser brought back: a code, or the platform's reason for not giving one. */
export type CallbackResult =
  | { readonly _tag: "Code"; readonly code: string }
  | { readonly _tag: "Refused"; readonly error: string; readonly description: string | null };

/** How the sign-in ended, shown on the page the browser lands on. */
export interface CallbackOutcome {
  readonly signedIn: boolean;
  readonly message: string;
}

/** Node's error code may sit a few causes down, under the server's own error. */
function errorCodes(error: unknown): ReadonlyArray<string> {
  const codes: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "string") codes.push(code);
    current = cause;
  }
  return codes;
}

export class LoopbackUnavailable extends Schema.TaggedError<LoopbackUnavailable>()(
  "LoopbackUnavailable",
  { port: Schema.Number, cause: Schema.Defect() },
) {
  override get message(): string {
    const busy = errorCodes(this.cause).includes("EADDRINUSE")
      ? ` Port ${this.port} is already in use.`
      : "";
    return `Codeitoris could not open a port on 127.0.0.1 for the browser to return to.${busy}`;
  }
}

export interface LoopbackListener {
  readonly redirectUri: string;
  readonly callback: Effect.Effect<CallbackResult>;
  /** Shows the outcome in the browser tab, which waits for it after handing over the code. */
  readonly finish: (outcome: CallbackOutcome) => Effect.Effect<void>;
}

// The tab shows a result only if the exchange answers within this time; the app shows it regardless.
const OUTCOME_WAIT = Duration.seconds(20);

const PAGE_HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer" };

const page = (outcome: CallbackOutcome, status = 200) =>
  HttpServerResponse.text(renderCallbackPage(outcome), {
    status,
    contentType: "text/html; charset=utf-8",
    headers: PAGE_HEADERS,
  });

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function renderCallbackPage(outcome: CallbackOutcome): string {
  const title = outcome.signedIn ? "Signed in to Codeitoris" : "Sign-in did not finish";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <title>${title}</title>
    <style>
      :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, "Segoe UI", sans-serif; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
        background: #f7f7f8; color: #1d1e22; }
      main { max-width: 28rem; }
      h1 { font-size: 1.25rem; font-weight: 600; margin: 0 0 8px; }
      p { margin: 0; line-height: 1.5; color: #4a4d55; }
      @media (prefers-color-scheme: dark) {
        body { background: #17181b; color: #ececef; }
        p { color: #b4b6bd; }
      }
    </style>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <p>${escapeHtml(outcome.message)}</p>
    </main>
  </body>
</html>`;
}

/**
 * Listens on 127.0.0.1 for the platform's redirect. Port 0 lets the OS pick a free port, which the
 * platform accepts for native clients. Closes with the scope.
 */
export const openLoopbackListener = Effect.fn("Codeitoris.openLoopbackListener")(function* (
  state: string,
  redirect: LoopbackRedirect,
): Effect.fn.Return<LoopbackListener, LoopbackUnavailable, Scope.Scope> {
  const callback = yield* Deferred.make<CallbackResult>();
  const outcome = yield* Deferred.make<CallbackOutcome>();

  const handler = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = new URL(request.originalUrl, "http://127.0.0.1");
    if (request.method !== "GET" || url.pathname !== redirect.path) {
      return HttpServerResponse.empty({ status: 404 });
    }
    const params = url.searchParams;
    // A stale tab or another program hitting the port must not end this attempt.
    if (params.get("state") !== state) {
      return page(
        {
          signedIn: false,
          message:
            "This sign-in link is from an earlier attempt. Go back to Codeitoris and sign in again.",
        },
        400,
      );
    }
    const code = params.get("code");
    const error = params.get("error");
    const result: CallbackResult | undefined =
      code !== null && code !== ""
        ? { _tag: "Code", code }
        : error !== null
          ? { _tag: "Refused", error, description: params.get("error_description") }
          : undefined;
    if (result === undefined) {
      return page(
        {
          signedIn: false,
          message:
            "The browser came back without a sign-in code. Go back to Codeitoris and try again.",
        },
        400,
      );
    }
    yield* Deferred.succeed(callback, result);
    const shown = yield* Deferred.await(outcome).pipe(Effect.timeoutOption(OUTCOME_WAIT));
    return page(
      Option.getOrElse(shown, () => ({
        signedIn: false,
        message: "Codeitoris is still finishing sign-in. You can close this tab.",
      })),
    );
  });

  const port = redirect.port;
  const server = yield* NodeHttpServer.make(() => NodeHttp.createServer(), {
    host: redirect.bindAddress,
    port,
    disablePreemptiveShutdown: true,
  }).pipe(Effect.mapError((cause) => new LoopbackUnavailable({ port, cause })));
  yield* server.serve(handler);
  const address = server.address;
  if (address._tag === "UnixPathAddress") {
    return yield* new LoopbackUnavailable({ port, cause: new Error("not a TCP address") });
  }

  return {
    redirectUri: `http://${redirect.host}:${address.port}${redirect.path}`,
    callback: Deferred.await(callback),
    finish: (shown) => Deferred.succeed(outcome, shown).pipe(Effect.asVoid),
  };
});
