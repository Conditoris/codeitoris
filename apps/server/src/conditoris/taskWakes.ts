import {
  type AgentSessionView,
  AgentSessionView as AgentSessionViewSchema,
  BOARD_EVENT,
  WakeConfirmation,
  WAKE_MESSAGE_PREFIX,
  wakePrompt,
  WakeView,
} from "@conditoris/client/board";
import {
  type BackendClientOptions,
  backendEndpoint,
  failureOf,
  sendToBackend,
} from "@conditoris/client/client";
import { isSessionEnded } from "@conditoris/client/problem";
import { ReviewDeliveryView } from "@conditoris/client/corrections";
import { ServerSentEventParser } from "@conditoris/client/serverSentEvents";
import {
  CommandId,
  isListedThreadLineage,
  isProviderNativeSubagentThread,
  MessageId,
  type OrchestrationV2ThreadShell,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";

import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProcessRunner from "../processRunner.ts";
import { callSessionTool } from "./backendSessionOpen.ts";
import { type ActiveSession, CodeitorisConnection } from "./CodeitorisConnection.ts";
import { isSendablePath, workingDirectoryOf } from "./codeitorisMcpServer.ts";
import { makeReviewDelivery } from "./reviewDelivery.ts";
import { ReviewCacheService } from "./reviewOriginals.ts";
import { TestPilotService } from "./testpilot/service.ts";

// The backend ends each stream after 15 minutes, so a quick reconnect is the normal case.
const RECONNECT_AFTER_END = Duration.seconds(1);
const RECONNECT_AFTER_FAILURE = Duration.seconds(15);
// The backend sends a heartbeat every 25 seconds, so a minute of silence means a dead connection.
const STREAM_IDLE_TIMEOUT = Duration.seconds(60);
const MAX_SUBAGENT_HOPS = 8;

class BoardStreamQuiet extends Schema.TaggedError<BoardStreamQuiet>()("BoardStreamQuiet", {}) {}

const decodeWake = Schema.decodeUnknownOption(Schema.fromJsonString(WakeView));
const decodeReview = Schema.decodeUnknownOption(Schema.fromJsonString(ReviewDeliveryView));
const decodeConfirmation = Schema.decodeUnknownOption(WakeConfirmation);
const decodeSessions = Schema.decodeUnknownOption(Schema.Array(AgentSessionViewSchema));

/** The thread a wake-up is for: the most recently active listed thread among `shells`. */
function newestListedThread(
  shells: ReadonlyArray<OrchestrationV2ThreadShell>,
): OrchestrationV2ThreadShell | null {
  let newest: OrchestrationV2ThreadShell | null = null;
  for (const shell of shells) {
    if (!isListedThreadLineage(shell.lineage)) continue;
    if (newest === null || DateTime.isGreaterThan(shell.updatedAt, newest.updatedAt))
      newest = shell;
  }
  return newest;
}

/** Whether a finished turn should tell the backend its session is idle, so teammates can wake it. */
export function shouldReportIdle(session: AgentSessionView | undefined): boolean {
  return session?.status === "working" || session?.status === "testing";
}

/**
 * The backend session a thread works in. The session keyed by the thread wins. Sessions from before
 * threads had keys are matched as before: the session a wake-up named, then one on the same task,
 * then a single own session in the folder, since the person's other machines can have a session in
 * a folder with the same path.
 */
export function sessionOfThread(
  sessions: ReadonlyArray<AgentSessionView>,
  folder: string,
  threadId: string,
  woken: { readonly sessionId: string; readonly taskId: string } | undefined,
): AgentSessionView | undefined {
  const own = sessions.filter(
    (candidate) => candidate.mine && candidate.workingDirectory === folder,
  );
  const keyed = own.find((candidate) => candidate.thread === threadId);
  if (keyed !== undefined) return keyed;
  const inFolder = own.filter((candidate) => candidate.thread == null);
  if (woken !== undefined) {
    const named = inFolder.find((candidate) => candidate.id === woken.sessionId);
    if (named !== undefined) return named;
    const onTask = inFolder.filter((candidate) => candidate.taskId === woken.taskId);
    if (onTask.length === 1) return onTask[0];
  }
  return inFolder.length === 1 ? inFolder[0] : undefined;
}

type FollowEnd = "ended" | "failed";

const make = Effect.fn("Codeitoris.TaskWakes.make")(function* (options: {
  readonly fetch?: typeof globalThis.fetch;
}) {
  const connection = yield* CodeitorisConnection;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
  const projectService = yield* Effect.serviceOption(ProjectService.ProjectService);
  const milestones = yield* MilestoneHub.MilestoneHub;
  const reviewCache = yield* ReviewCacheService;
  const testPilot = yield* Effect.serviceOption(TestPilotService);
  // Placing a review reads files and runs git, so delivery carries the services it needs.
  const diskServices = yield* Effect.context<
    FileSystem.FileSystem | Path.Path | ProcessRunner.ProcessRunner
  >();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const layerScope = yield* Effect.scope;
  const handling = new Set<string>();
  // The backend session each woken thread works in, so turn end marks that one idle.
  const wokenSessions = new Map<string, { readonly sessionId: string; readonly taskId: string }>();

  const backendOf = (active: ActiveSession): BackendClientOptions => ({
    baseUrl: active.baseUrl,
    token: active.token,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });

  const threadIn = Effect.fn("Codeitoris.TaskWakes.threadIn")(function* (wake: {
    readonly thread?: string | null | undefined;
    readonly workingDirectory: string;
  }) {
    if (wake.thread != null) {
      let named = yield* projectionStore.findThread(ThreadId.make(wake.thread));
      // A provider's own subagent takes no messages, so the chat that spawned it is woken instead.
      for (let hops = 0; named !== null && hops < MAX_SUBAGENT_HOPS; hops++) {
        if (!isProviderNativeSubagentThread(named) || named.lineage.parentThreadId === null) break;
        named = yield* projectionStore.findThread(named.lineage.parentThreadId);
      }
      return named === null ? null : { id: named.id, projectId: named.projectId };
    }
    const folder = wake.workingDirectory;
    const inWorktree = yield* projectionStore.getShellSnapshot({
      location: "active",
      worktreePath: folder,
    });
    const worktreeThread = newestListedThread(inWorktree.threads);
    if (worktreeThread !== null) return worktreeThread;
    if (Option.isNone(projectService)) return null;
    const project = yield* projectService.value.getByWorkspaceRoot(folder);
    if (Option.isNone(project)) return null;
    const inProject = yield* projectionStore.getShellSnapshot({
      location: "active",
      projectId: project.value.id,
    });
    return newestListedThread(inProject.threads.filter((shell) => shell.worktreePath === null));
  });

  const confirmWake = Effect.fn("Codeitoris.TaskWakes.confirmWake")(function* (
    active: ActiveSession,
    sessionId: string,
  ) {
    const response = yield* sendToBackend(
      backendOf(active),
      `/v1/sessions/${encodeURIComponent(sessionId)}/wake`,
      { method: "POST" },
    );
    const body: unknown = yield* Effect.promise(() => response.json().catch(() => undefined));
    // 404: confirmed already, or the session made a call since. Either way it is awake.
    if (response.status === 404) return null;
    if (!response.ok) {
      const failure = failureOf(backendOf(active), response, body);
      yield* Effect.logWarning("The backend did not confirm a wake-up.", {
        cause: failure.message,
      });
      return null;
    }
    return Option.getOrNull(decodeConfirmation(body));
  });

  const wake = Effect.fn("Codeitoris.TaskWakes.wake")(function* (
    active: ActiveSession,
    wake: WakeView,
  ) {
    const thread = yield* threadIn(wake);
    if (thread === null) {
      yield* Effect.logInfo("No thread here matches a wake-up.", {
        workingDirectory: wake.workingDirectory,
        thread: wake.thread,
      });
      return;
    }
    const confirmed = yield* confirmWake(active, wake.sessionId);
    // At the cap the owner sees wake_capped on the board, and the message waits for the next call.
    if (confirmed === null || !confirmed.wake) return;
    wokenSessions.set(thread.id, { sessionId: wake.sessionId, taskId: wake.taskId });
    const id = `${WAKE_MESSAGE_PREFIX}${wake.messageId}`;
    const sent = yield* threads
      .sendToThread({
        projectId: thread.projectId,
        commandId: CommandId.make(id),
        threadId: thread.id,
        messageId: MessageId.make(id),
        text: wakePrompt(wake.from),
        attachments: [],
        mode: "queue",
        // An agent message from the server shows as sent by the app, so the chat never presents
        // it as the person's own prompt.
        createdBy: "agent",
        creationSource: "server",
      })
      .pipe(Effect.exit);
    if (sent._tag === "Success") return;
    // The wake-up is spent, but no turn started. Idle again, the session can be woken by the
    // backend's next resend instead of waiting for a call that never comes.
    yield* Effect.logWarning("Codeitoris could not start a turn for a teammate's message.", {
      cause: sent.cause,
    });
    const failure = yield* callSessionTool(
      backendOf(active),
      { workingDirectory: wake.workingDirectory, thread: wake.thread ?? null },
      "session_update",
      {
        status: "idle",
      },
    );
    if (failure !== null) {
      yield* Effect.logWarning("Codeitoris could not mark a session idle after a failed wake-up.", {
        failure,
      });
    }
  });

  const deliverReview = makeReviewDelivery({
    cache: reviewCache.cache,
    threadIn: (view) => threadIn(view).pipe(Effect.orElseSucceed(() => null)),
    threads,
  });

  const onReview = Effect.fn("Codeitoris.TaskWakes.onReview")(function* (
    active: ActiveSession,
    data: string,
  ) {
    const parsed = decodeReview(data);
    // The backend sends a submitted review again after each reconnect until it is delivered.
    if (Option.isNone(parsed)) return;
    const key = `review:${parsed.value.submissionId}`;
    if (handling.has(key)) return;
    handling.add(key);
    yield* deliverReview(backendOf(active), parsed.value).pipe(
      Effect.provide(diskServices),
      Effect.catchCause((cause) =>
        Effect.logWarning("Codeitoris could not deliver a review to its thread.", { cause }),
      ),
      Effect.ensuring(Effect.sync(() => handling.delete(key))),
      Effect.forkIn(layerScope),
    );
  });

  const onEvent = Effect.fn("Codeitoris.TaskWakes.onEvent")(function* (
    active: ActiveSession,
    name: string,
    data: string,
  ) {
    if (name === BOARD_EVENT.review) return yield* onReview(active, data);
    if (Option.isSome(testPilot)) {
      const { bridge } = testPilot.value;
      // A bridge call can wait minutes for a game to start, so it never holds up the stream.
      if (name === BOARD_EVENT.testpilot) return void bridge.onCall(data);
      if (name === BOARD_EVENT.ready) return void bridge.onBoardReady();
    }
    if (name !== BOARD_EVENT.wake) return;
    const parsed = decodeWake(data);
    // The backend sends a waiting wake-up again after each reconnect.
    if (Option.isNone(parsed) || handling.has(parsed.value.messageId)) return;
    const messageId = parsed.value.messageId;
    handling.add(messageId);
    yield* wake(active, parsed.value).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Codeitoris could not wake a thread for a teammate's message.", {
          cause,
        }),
      ),
      Effect.ensuring(Effect.sync(() => handling.delete(messageId))),
      Effect.forkIn(layerScope),
    );
  });

  const followOnce: Effect.Effect<FollowEnd> = Effect.gen(function* () {
    const active = yield* connection.activeSession;
    if (active === null) return "failed" as const;
    const response = yield* Effect.tryPromise({
      try: (signal) =>
        fetchImpl(backendEndpoint(active.baseUrl, "/v1/board/events"), {
          headers: {
            authorization: `Bearer ${active.token}`,
            accept: "text/event-stream",
            // A compressed event stream reaches the reader only as fast as the encoder flushes.
            "accept-encoding": "identity",
          },
          signal,
        }),
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null));
    if (response === null) return "failed" as const;
    if (!response.ok || response.body === null) {
      const body: unknown = yield* Effect.promise(() => response.json().catch(() => undefined));
      const failure = failureOf(backendOf(active), response, body);
      if (isSessionEnded(failure)) yield* connection.endSession(failure.message, active.token);
      return "failed" as const;
    }
    const parser = new ServerSentEventParser();
    const decoder = new TextDecoder();
    return yield* Stream.fromReadableStream({
      evaluate: () => response.body!,
      onError: (cause) => cause,
    }).pipe(
      Stream.timeoutOrElse({
        duration: STREAM_IDLE_TIMEOUT,
        orElse: () => Stream.fail(new BoardStreamQuiet()),
      }),
      Stream.runForEach((chunk) =>
        Effect.forEach(parser.push(decoder.decode(chunk, { stream: true })), (event) =>
          onEvent(active, event.event, event.data),
        ),
      ),
      Effect.as("ended" as const),
      Effect.orElseSucceed(() => "failed" as const),
    );
  });

  const followBoard = followOnce.pipe(
    Effect.flatMap((end) =>
      Effect.sleep(end === "ended" ? RECONNECT_AFTER_END : RECONNECT_AFTER_FAILURE),
    ),
    Effect.forever,
  );

  const reportIdle = Effect.fn("Codeitoris.TaskWakes.reportIdle")(function* (
    threadId: OrchestrationV2ThreadShell["id"],
    subagent: boolean,
  ) {
    const active = yield* connection.activeSession;
    if (active === null) return;
    const folder = yield* workingDirectoryOf(threadId, projectionStore, projectService).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (folder === null || !isSendablePath(folder)) return;
    const response = yield* sendToBackend(backendOf(active), "/v1/sessions");
    if (!response.ok) return;
    const sessions = decodeSessions(
      yield* Effect.promise(() => response.json().catch(() => undefined)),
    );
    const session = sessionOfThread(
      Option.getOrElse(sessions, () => []),
      folder,
      threadId,
      wokenSessions.get(threadId),
    );
    // Only a subagent's own keyed session: the folder fallbacks would find its parent's.
    if (subagent && session?.thread !== threadId) return;
    if (session === undefined || !shouldReportIdle(session)) return;
    const place = { workingDirectory: folder, thread: session.thread ?? null };
    const failure = yield* callSessionTool(backendOf(active), place, "session_update", {
      status: "idle",
    });
    if (failure !== null) {
      yield* Effect.logDebug("Codeitoris could not mark a session idle.", { folder, failure });
    }
  });

  // Subscribed before the layer finishes, so no turn that ends after startup goes unseen.
  const settled = yield* milestones.subscribe();
  const reportIdleAtTurnEnd = settled.pipe(
    Stream.runForEach((event) =>
      event.type === "thread.run_settled" && event.threadId !== null
        ? reportIdle(event.threadId, event.isSubagentChild).pipe(
            Effect.orElseSucceed(() => undefined),
          )
        : Effect.void,
    ),
  );

  yield* Effect.forkScoped(followBoard);
  yield* Effect.forkScoped(reportIdleAtTurnEnd);
});

/**
 * Follows the board's event stream as this machine's session. A `wake` starts a turn in the
 * session's thread once the backend confirms it is under its hourly cap, and a finished turn marks
 * the session idle. A `review` goes to the thread as one queued prompt, a `testpilot` call to the
 * TestPilot bridge.
 */
export const layer = (options: { readonly fetch?: typeof globalThis.fetch } = {}) =>
  Layer.effectDiscard(make(options));
