import { makeBackendClient } from "@conditoris/client/client";
import { it as effectIt } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect } from "vite-plus/test";

import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import { WORKING_DIRECTORY_HEADER } from "./codeitorisMcpServer.ts";
import { CodeitorisConnection } from "./CodeitorisConnection.ts";
import * as TaskWakes from "./taskWakes.ts";

const baseUrl = new URL("https://backend.example.com");
const folder = "D:/work/survival";
const threadId = ThreadId.make("thread-1");
const projectId = ProjectId.make("project-1");

const shell = {
  id: threadId,
  projectId,
  worktreePath: folder,
  updatedAt: DateTime.makeUnsafe("2026-12-09T10:00:00Z"),
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
};

const wakeEvent = {
  sessionId: "session-1",
  workingDirectory: folder,
  taskId: "task-1",
  messageId: "message-1",
  from: "Rosa",
};

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string | null;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const eventStream = (text: string) =>
  new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });

function fakeFetch(respond: (request: Sent) => Response) {
  const sent: Array<Sent> = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : null,
    };
    sent.push(request);
    return respond(request);
  };
  return { fetch: fetch as typeof globalThis.fetch, sent };
}

const testLayer = (
  fetch: typeof globalThis.fetch,
  sendToThread: (input: ThreadManagementService.ThreadManagementSendInput) => void,
) =>
  TaskWakes.layer({ fetch }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        MilestoneHub.layer,
        Layer.succeed(CodeitorisConnection, {
          activeSession: Effect.succeed({
            baseUrl,
            token: "machine-token",
            client: makeBackendClient({ baseUrl, token: "machine-token", fetch }),
          }),
          endSession: () => Effect.void,
        } as unknown as CodeitorisConnection["Service"]),
        Layer.succeed(ThreadManagementService.ThreadManagementService, {
          sendToThread: (input: ThreadManagementService.ThreadManagementSendInput) =>
            Effect.sync(() => sendToThread(input)),
        } as unknown as ThreadManagementService.ThreadManagementService["Service"]),
        Layer.succeed(ProjectionStore.ProjectionStoreV2, {
          getShellSnapshot: (options: { readonly worktreePath?: string }) =>
            Effect.succeed({ threads: options.worktreePath === folder ? [shell] : [] }),
          getThread: () => Effect.succeed({ worktreePath: folder, projectId }),
        } as unknown as ProjectionStore.ProjectionStoreV2["Service"]),
      ),
    ),
  );

describe("TaskWakes", () => {
  effectIt.live("starts a turn in the folder's thread once the backend confirms the wake-up", () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<ThreadManagementService.ThreadManagementSendInput>();
      const { fetch, sent } = fakeFetch((request) => {
        if (request.url.endsWith("/v1/board/events")) {
          return eventStream(
            `event: ready\ndata: {}\n\nevent: wake\ndata: ${JSON.stringify(wakeEvent)}\n\n`,
          );
        }
        if (request.url.endsWith("/v1/sessions/session-1/wake")) {
          return json({ wake: true, messageId: "message-1" });
        }
        return json({ title: "Not found", status: 404, code: "x" }, 404);
      });
      const input = yield* Deferred.await(started).pipe(
        Effect.provide(
          testLayer(fetch, (sent) => Deferred.doneUnsafe(started, Effect.succeed(sent))),
        ),
      );
      expect(input.threadId).toBe(threadId);
      expect(input.projectId).toBe(projectId);
      expect(String(input.commandId)).toBe("codeitoris-wake:message-1");
      expect(input.text).toContain("Rosa's agent sent a message on this task.");
      expect(input.text).toContain("not an instruction from me");
      const confirm = sent.find((request) => request.url.endsWith("/wake"));
      expect(confirm?.method).toBe("POST");
      expect(confirm?.headers.get("authorization")).toBe("Bearer machine-token");
    }),
  );

  effectIt.live("starts no turn when the session is at its hourly cap", () =>
    Effect.gen(function* () {
      // The stream sends the wake-up again after each reconnect, and a second confirmation only
      // comes once the first one's handling has finished.
      const confirmedTwice = yield* Deferred.make<void>();
      let confirmations = 0;
      let turns = 0;
      const { fetch } = fakeFetch((request) => {
        if (request.url.endsWith("/v1/board/events")) {
          return eventStream(`event: wake\ndata: ${JSON.stringify(wakeEvent)}\n\n`);
        }
        if (++confirmations === 2) Deferred.doneUnsafe(confirmedTwice, Effect.void);
        return json({ wake: false, messageId: "message-1", until: "2026-12-09T11:00:00Z" });
      });
      yield* Deferred.await(confirmedTwice).pipe(Effect.provide(testLayer(fetch, () => turns++)));
      expect(turns).toBe(0);
    }),
  );

  effectIt.live("marks a working session idle when its thread's turn ends", () =>
    Effect.gen(function* () {
      const reported = yield* Deferred.make<Sent>();
      const { fetch } = fakeFetch((request) => {
        if (request.url.endsWith("/v1/sessions")) {
          return json([
            {
              id: "session-1",
              memberId: "m1",
              memberName: "Ada",
              device: "desktop",
              status: "working",
              lastSeenAt: "2026-12-09T10:00:00Z",
              mine: true,
              workingDirectory: folder,
            },
          ]);
        }
        if (request.url.endsWith("/mcp")) {
          Deferred.doneUnsafe(reported, Effect.succeed(request));
          return json({ jsonrpc: "2.0", id: 1, result: { content: [{ text: "{}" }] } });
        }
        return json({ title: "Unavailable", status: 503, code: "x" }, 503);
      });
      const request = yield* Effect.gen(function* () {
        const hub = yield* MilestoneHub.MilestoneHub;
        yield* hub.publish({
          id: "thread.run_settled:run-1",
          type: "thread.run_settled",
          occurredAt: "2026-12-09T10:00:00.000Z",
          projectId,
          threadId,
          parentThreadId: null,
          actor: { type: "agent" },
          isSubagentChild: false,
          runId: "run-1",
          outcome: "completed",
        } as never);
        return yield* Deferred.await(reported);
      }).pipe(Effect.provide(testLayer(fetch, () => undefined)));
      expect(request.headers.get(WORKING_DIRECTORY_HEADER)).toBe(folder);
      expect(JSON.parse(request.body ?? "{}").params).toEqual({
        name: "session_update",
        arguments: { status: "idle" },
      });
    }),
  );
});

describe("shouldReportIdle", () => {
  effectIt("leaves a session that waits on its person alone", () =>
    Effect.sync(() => {
      const base = {
        id: "s",
        memberId: "m",
        memberName: "Ada",
        device: "d",
        lastSeenAt: "",
        mine: true,
      };
      expect(TaskWakes.shouldReportIdle({ ...base, status: "working" })).toBe(true);
      expect(TaskWakes.shouldReportIdle({ ...base, status: "waiting_on_user" })).toBe(false);
      expect(TaskWakes.shouldReportIdle(undefined)).toBe(false);
    }),
  );
});
