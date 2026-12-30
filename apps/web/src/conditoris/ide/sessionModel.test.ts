import type { AgentSessionView, BoardView, TaskRowView } from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import { openedSession, type SessionInputs, sessionRows, sessionsByThread } from "./sessionModel";

const thread = (id: string, extra: Partial<EnvironmentThreadShell> = {}) =>
  ({
    environmentId: "env",
    id,
    projectId: "p1",
    title: `Thread ${id}`,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: id },
    pullRequests: [],
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    runtime: null,
    archivedAt: null,
    deletedAt: null,
    updatedAt: "2026-12-09T10:00:00Z",
    ...extra,
  }) as unknown as EnvironmentThreadShell;

const session = (id: string, threadId: string, extra: Partial<AgentSessionView> = {}) =>
  ({
    id,
    memberId: "me",
    memberName: "Ada",
    device: "desktop",
    status: "idle",
    lastSeenAt: "2026-12-09T09:00:00Z",
    mine: true,
    thread: threadId,
    ...extra,
  }) as AgentSessionView;

const member = (id: string, name: string) => ({ id, name });

const task = (id: string, extra: Partial<TaskRowView> = {}): TaskRowView => ({
  id,
  title: `Task ${id}`,
  project: "alpha",
  network: "Alpha",
  status: "active",
  owner: member("me", "Ada"),
  members: [member("me", "Ada")],
  sessionCount: 1,
  sessions: [],
  branches: [],
  tickets: [],
  createdAt: "2026-12-09T08:00:00Z",
  lastActivityAt: "2026-12-09T10:00:00Z",
  mine: true,
  canJoin: false,
  ...extra,
});

const inputs = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  sessions: ReadonlyArray<AgentSessionView>,
  board: BoardView | null,
): SessionInputs => ({
  threads,
  threadKey: (shell) => `env:${shell.id}`,
  sessions: sessionsByThread(sessions),
  board,
});

describe("session rows", () => {
  it("leaves side chats, subagents and archived threads out", () => {
    const rows = sessionRows(
      inputs(
        [
          thread("t1"),
          thread("side", {
            lineage: {
              parentThreadId: "t1",
              relationshipToParent: null,
              rootThreadId: "t1",
              sideChat: true,
            } as never,
          }),
          thread("old", { archivedAt: "2026-12-01T00:00:00Z" }),
        ],
        [],
        null,
      ),
    );
    expect(rows.map((row) => row.thread.id)).toEqual(["t1"]);
  });

  it("takes a session's ticket from its task", () => {
    const board: BoardView = {
      waiting: [],
      mine: [task("k1", { tickets: ["ABC-1"] as never })],
      team: [],
    };
    const shared = inputs(
      [thread("t1"), thread("t2")],
      [session("s1", "t1", { taskId: "k1" })],
      board,
    );
    expect(sessionRows(shared).map((row) => row.ticket)).toEqual(["ABC-1", null]);
  });
});

const subagent = (id: string, parent: string, extra: Partial<EnvironmentThreadShell> = {}) =>
  thread(id, {
    lineage: { parentThreadId: parent, relationshipToParent: "subagent", rootThreadId: "t1" },
    ...extra,
  } as Partial<EnvironmentThreadShell>);

describe("opened session", () => {
  it("opens a session on its own thread", () => {
    const shared = inputs([thread("t1")], [], null);
    const opened = openedSession(shared, sessionRows(shared), "env", "t1");
    expect(opened?.row.thread.id).toBe("t1");
    expect(opened?.thread.id).toBe("t1");
  });

  it("opens a nested subagent under the session that started it", () => {
    const shared = inputs([thread("t1"), subagent("a1", "t1"), subagent("a2", "a1")], [], null);
    const opened = openedSession(shared, sessionRows(shared), "env", "a2");
    expect(opened?.row.thread.id).toBe("t1");
    expect(opened?.thread.id).toBe("a2");
  });

  it("opens a session the pickers leave out", () => {
    const old = Array.from({ length: 31 }, (_, index) =>
      thread(`n${index}`, { updatedAt: `2026-12-10T10:${String(index).padStart(2, "0")}:00Z` }),
    );
    const shared = inputs([thread("t1"), ...old], [], null);
    const rows = sessionRows(shared);
    expect(rows.some((row) => row.thread.id === "t1")).toBe(false);
    expect(openedSession(shared, rows, "env", "t1")?.row.thread.id).toBe("t1");
  });

  it("opens a task delegated from a linked environment under the session that delegated it", () => {
    const delegated = thread("d1", {
      environmentId: "linked",
      delegatedFrom: { environmentId: "env", threadId: "t1", title: "Thread t1" },
    } as never);
    const shared = inputs([thread("t1"), delegated], [], null);
    const opened = openedSession(shared, sessionRows(shared), "linked", "d1");
    expect(opened?.row.thread.id).toBe("t1");
    expect(opened?.thread.id).toBe("d1");
  });

  it("opens a delegated task as its own session while the delegating one is not loaded", () => {
    const delegated = thread("d1", {
      environmentId: "linked",
      delegatedFrom: { environmentId: "env", threadId: "gone", title: "Gone" },
    } as never);
    const shared = inputs([delegated], [], null);
    expect(openedSession(shared, sessionRows(shared), "linked", "d1")?.row.thread.id).toBe("d1");
  });

  it("opens nothing for an archived thread or a subagent whose session is gone", () => {
    const shared = inputs(
      [thread("old", { archivedAt: "2026-12-01T00:00:00Z" }), subagent("a1", "missing")],
      [],
      null,
    );
    const rows = sessionRows(shared);
    expect(openedSession(shared, rows, "env", "old")).toBeNull();
    expect(openedSession(shared, rows, "env", "a1")).toBeNull();
    expect(openedSession(shared, rows, "env", undefined)).toBeNull();
  });
});
