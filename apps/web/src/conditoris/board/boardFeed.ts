/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { BOARD_EVENT, type WakeCappedView } from "@conditoris/client/board";
import { LOCAL_PROXY_PREFIX } from "@conditoris/client/localApi";
import { type ServerSentEvent, ServerSentEventParser } from "@conditoris/client/serverSentEvents";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";
import { useEffect } from "react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";

import * as PrimaryEnvironmentHttpLayer from "../../environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { boardApi } from "./boardApi";
import { findTask } from "./boardModel";
import { useBoardStore } from "./boardStore";

// The backend closes each stream after 15 minutes; reconnecting then is routine.
const RECONNECT_AFTER_END = "1 second";
const RECONNECT_AFTER_FAILURE = "10 seconds";
// The backend sends a heartbeat every 25 seconds, so a minute of silence means a dead connection.
const STREAM_IDLE_TIMEOUT = "60 seconds";

class BoardStreamQuiet extends Schema.TaggedError<BoardStreamQuiet>()("BoardStreamQuiet", {}) {}

/** Reads `/v1/board/events` through the proxy until it ends. True when it ended cleanly. */
const followOnce = Effect.fn("Codeitoris.BoardFeed.followOnce")(
  function* (onEvent: (event: ServerSentEvent) => void) {
    const client = yield* HttpClient.HttpClient;
    const request = HttpClientRequest.get(
      resolvePrimaryEnvironmentHttpUrl(`${LOCAL_PROXY_PREFIX}/board/events`),
    ).pipe(HttpClientRequest.setHeader("accept", "text/event-stream"));
    const response = yield* client.execute(request);
    if (response.status !== 200) return false;
    const parser = new ServerSentEventParser();
    yield* response.stream.pipe(
      Stream.timeoutOrElse({
        duration: STREAM_IDLE_TIMEOUT,
        orElse: () => Stream.fail(new BoardStreamQuiet()),
      }),
      Stream.decodeText,
      Stream.runForEach((chunk) => Effect.sync(() => parser.push(chunk).forEach(onEvent))),
    );
    return true;
  },
  Effect.provide(PrimaryEnvironmentHttpLayer.layer),
  Effect.orElseSucceed(() => false),
);

function untilTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { timeStyle: "short" });
}

function showWakeCapped(capped: WakeCappedView) {
  const task = findTask(useBoardStore.getState().board, capped.taskId);
  toastManager.add(
    stackedThreadToast({
      type: "warning",
      title: task === null ? "Wake-ups paused for a session" : `Wake-ups paused on ${task.title}`,
      description: `${capped.reason} Wake-ups start again at ${untilTime(capped.until)}.`,
      timeout: 0,
      actionProps: {
        children: "Turn off wake-ups",
        onClick: () => {
          void boardApi.setWakeUps(capped.sessionId, false).catch((error: unknown) =>
            toastManager.add({
              type: "error",
              title: "Could not turn off wake-ups",
              description: error instanceof Error ? error.message : String(error),
            }),
          );
        },
      },
    }),
  );
}

function onEvent(event: ServerSentEvent) {
  const store = useBoardStore.getState();
  if (event.event === BOARD_EVENT.ready) {
    store.setFeed("live");
    // Anything missed while away is only in the board itself.
    void store.load();
    return;
  }
  if (event.event === BOARD_EVENT.end) return;
  const capped = store.apply(event.event, event.data);
  if (capped !== null) showWakeCapped(capped);
}

const follow = Effect.gen(function* () {
  for (;;) {
    const setFeed = useBoardStore.getState().setFeed;
    setFeed(useBoardStore.getState().board === null ? "connecting" : "stale");
    const ended = yield* followOnce(onEvent);
    if (useBoardStore.getState().board !== null) setFeed("stale");
    yield* Effect.sleep(ended ? RECONNECT_AFTER_END : RECONNECT_AFTER_FAILURE);
  }
});

/**
 * Keeps the board store in step with the backend while this machine is signed in, and tells the
 * person when one of their sessions reaches its wake-up cap. Mounted once, in the sidebar.
 */
export function useBoardFeed(signedIn: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the board's event stream open while signed in and closes it on sign-out.
  useEffect(() => {
    if (!signedIn) {
      useBoardStore.getState().reset();
      return;
    }
    const fiber = Effect.runFork(follow);
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
      useBoardStore.getState().setFeed("off");
    };
  }, [signedIn]);
}
