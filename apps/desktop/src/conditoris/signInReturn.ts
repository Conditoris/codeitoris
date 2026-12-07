import {
  AWAIT_SIGN_IN_RETURN_CHANNEL,
  FINISH_SIGN_IN_RETURN_CHANNEL,
  OPEN_SIGN_IN_RETURN_CHANNEL,
} from "@conditoris/client/desktopBridge";
import { CallbackOutcome, CallbackResult } from "@conditoris/client/localApi";
import { type LoopbackListener, openLoopbackListener } from "@conditoris/client/loopbackCallback";
import { loopbackRedirect, randomToken } from "@conditoris/client/pkce";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";

import * as DesktopIpc from "../ipc/DesktopIpc.ts";

// The server gives up on the attempt after five minutes; the port only has to stay open that long.
const LISTEN_FOR = Duration.minutes(10);

export class CodeitorisSignInReturnError extends Schema.TaggedError<CodeitorisSignInReturnError>()(
  "CodeitorisSignInReturnError",
  { detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

interface OpenReturn {
  readonly state: string;
  readonly listener: LoopbackListener;
  readonly scope: Scope.Closeable;
  /** Done once the listener closes, so a waiting renderer stops waiting. */
  readonly closed: Deferred.Deferred<void>;
}

/** One sign-in at a time, so a renderer that never finishes leaves at most one port open. */
const current = Ref.makeUnsafe<OpenReturn | null>(null);

const closeCurrent = Effect.flatMap(Ref.getAndSet(current, null), (open) =>
  open === null ? Effect.void : Scope.close(open.scope, Exit.void),
);

/** Closes the listener for `state` only, so a stale caller cannot close a newer sign-in. */
const closeFor = (state: string) =>
  Effect.flatMap(
    Ref.modify(current, (open) =>
      open !== null && open.state === state ? [open, null] : [null, open],
    ),
    (open) => (open === null ? Effect.void : Scope.close(open.scope, Exit.void)),
  );

const openFor = (state: string) =>
  Ref.get(current).pipe(
    Effect.filterOrFail(
      (open): open is OpenReturn => open !== null && open.state === state,
      () =>
        new CodeitorisSignInReturnError({
          detail: "This sign-in is no longer waiting for the browser. Sign in again.",
        }),
    ),
  );

export const openSignInReturn = Effect.fn("desktop.conditoris.openSignInReturn")(function* (
  redirectUri: string,
) {
  const redirect = loopbackRedirect(redirectUri);
  if (redirect === null) {
    return yield* new CodeitorisSignInReturnError({
      detail:
        "The backend's sign-in return address is not on this machine, so Codeitoris will not use it.",
    });
  }
  yield* closeCurrent;
  const state = randomToken(16);
  const scope = yield* Scope.make("sequential");
  const closed = yield* Deferred.make<void>();
  yield* Scope.addFinalizer(scope, Deferred.succeed(closed, undefined));
  const listener = yield* openLoopbackListener(state, redirect).pipe(
    Effect.provideService(Scope.Scope, scope),
    Effect.onError(() => Scope.close(scope, Exit.void)),
    Effect.mapError(
      (error) => new CodeitorisSignInReturnError({ detail: `${error.message} Try again.` }),
    ),
  );
  yield* Ref.set(current, { state, listener, scope, closed });
  // Closes the port even if the renderer never asks for the result.
  yield* Deferred.await(closed).pipe(
    Effect.timeoutOrElse({ duration: LISTEN_FOR, orElse: () => Effect.void }),
    Effect.andThen(closeFor(state)),
    Effect.forkDetach,
  );
  return { redirectUri: listener.redirectUri, state };
});

export const awaitSignInReturn = Effect.fn("desktop.conditoris.awaitSignInReturn")(function* (
  state: string,
) {
  const open = yield* openFor(state);
  return yield* Effect.raceFirst(
    Effect.map(open.listener.callback, (result): CallbackResult | null => result),
    Effect.as(Deferred.await(open.closed), null),
  );
});

export const finishSignInReturn = Effect.fn("desktop.conditoris.finishSignInReturn")(function* ({
  state,
  outcome,
}: {
  readonly state: string;
  readonly outcome: CallbackOutcome | null;
}) {
  const open = yield* Effect.option(openFor(state));
  if (Option.isNone(open)) return;
  if (outcome !== null) yield* open.value.listener.finish(outcome);
  yield* closeFor(state);
});

const State = Schema.String.check(Schema.isMaxLength(256));

const ipcMethods = [
  DesktopIpc.makeIpcMethod({
    channel: OPEN_SIGN_IN_RETURN_CHANNEL,
    payload: Schema.String.check(Schema.isMaxLength(2048)),
    result: Schema.Struct({ redirectUri: Schema.String, state: Schema.String }),
    handler: openSignInReturn,
  }),
  DesktopIpc.makeIpcMethod({
    channel: AWAIT_SIGN_IN_RETURN_CHANNEL,
    payload: State,
    result: Schema.NullOr(CallbackResult),
    handler: awaitSignInReturn,
  }),
  DesktopIpc.makeIpcMethod({
    channel: FINISH_SIGN_IN_RETURN_CHANNEL,
    payload: Schema.Struct({ state: State, outcome: Schema.NullOr(CallbackOutcome) }),
    result: Schema.Void,
    handler: finishSignInReturn,
  }),
] as const;

export const installCodeitorisIpcHandlers = Effect.fn("desktop.conditoris.installIpcHandlers")(
  function* () {
    const ipc = yield* DesktopIpc.DesktopIpc;
    for (const method of ipcMethods) yield* ipc.handle(method);
    yield* Effect.addFinalizer(() => closeCurrent);
  },
);
