import type { AgentSessionView, BoardView, TaskRowView } from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  groupSessions,
  liveSubagents,
  openedSession,
  type SessionInputs,
  sessionRows,
  sessionsByThread,
  agentPicks,
  sessionStates,
  shownThread,
} from "./sessionModel";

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
  projectTitle: () => "Local project",
  sessions: sessionsByThread(sessions),
  board,
});

describe("session states", () => {
  it("puts waiting on you before a failing check and work", () => {
    const shell = thread("t1", {
      hasPendingUserInput: true,
      runtime: { status: "running" } as never,
      pullRequests: [
        { repository: "acme/api", number: 7, snapshot: { checksState: "failing" } } as never,
      ],
    });
    const states = sessionStates(shell, null, []);
    expect(states.map((state) => state.kind)).toEqual(["waiting", "failing", "working"]);
    expect(states[1]!.label).toBe("Check failing: api#7");
  });

  it("counts a handoff waiting on the member's session as waiting", () => {
    const states = sessionStates(thread("t1"), session("s1", "t1"), [
      {
        kind: "handoff",
        id: "h1",
        taskId: "k1",
        taskTitle: "K",
        from: "Bo",
        text: "",
        sessionId: "s1",
      },
    ]);
    expect(states.map((state) => state.kind)).toEqual(["waiting"]);
  });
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

  it("groups sessions by network under their tasks", () => {
    const board: BoardView = { waiting: [], mine: [task("k1")], team: [] };
    const shared = inputs(
      [thread("t1"), thread("t2")],
      [session("s1", "t1", { taskId: "k1" })],
      board,
    );
    const groups = groupSessions(sessionRows(shared), shared);
    expect(groups.map((group) => group.label)).toEqual(["Alpha", "Local project"]);
    expect(groups[0]!.blocks[0]!.task?.id).toBe("k1");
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

describe("agent picks", () => {
  const shared = inputs([thread("t1", { worktreePath: "/wt/parent" })], [], null);
  const row = sessionRows(shared)[0]!;
  const shell = (id: string, status: string, worktreePath: string | null) => ({
    id: id as never,
    title: id === "a3" ? " " : `Agent ${id}`,
    status: status as never,
    activityRunStatus: null,
    worktreePath,
  });

  it("offers nothing for a session that never started a subagent", () => {
    expect(agentPicks(row, false, [], () => undefined)).toEqual([]);
  });

  it("offers the main agent and each subagent, saying which works and where", () => {
    const open = vi.fn();
    const picks = agentPicks(
      row,
      false,
      [
        shell("a1", "running", "/wt/parent"),
        shell("a2", "idle", "/wt/child"),
        shell("a3", "idle", null),
      ],
      open,
    );
    expect(picks.map((pick) => [pick.label, pick.detail])).toEqual([
      ["Main agent", undefined],
      ["Agent a1", "Working"],
      ["Agent a2", "Idle, own checkout"],
      ["Untitled subagent", "Idle"],
    ]);
    picks[2]!.onPick();
    picks[0]!.onPick();
    expect(open.mock.calls).toEqual([["a2"], ["t1"]]);
  });

  it("keeps the way back to the main agent while a subagent shows", () => {
    expect(agentPicks(row, true, [], () => undefined).map((pick) => pick.label)).toEqual([
      "Main agent",
    ]);
  });
});

describe("rolled-back subagents", () => {
  const shells = [subagent("a1", "t1"), subagent("a2", "a1"), subagent("a3", "t1")] as never[];
  const projection = {
    runs: [
      { id: "r1", status: "rolled_back" },
      { id: "r2", status: "completed" },
    ],
    subagents: [
      { runId: "r1", childThreadId: "a1" },
      { runId: "r2", childThreadId: "a3" },
    ],
  } as never;
  const ids = (list: ReadonlyArray<{ readonly id: string }>) => list.map((shell) => shell.id);

  it("leaves out a subagent only a rolled-back run started, with the subagents under it", () => {
    expect(ids(liveSubagents(shells, projection))).toEqual(["a3"]);
  });

  it("keeps every subagent until the session's projection loads", () => {
    expect(ids(liveSubagents(shells, null))).toEqual(["a1", "a2", "a3"]);
  });

  it("shows the session's own thread in place of a rolled-back subagent", () => {
    const shared = inputs([thread("t1"), subagent("a1", "t1"), subagent("a3", "t1")], [], null);
    const rows = sessionRows(shared);
    const live = liveSubagents(shells, projection);
    expect(shownThread(openedSession(shared, rows, "env", "a1")!, live).id).toBe("t1");
    expect(shownThread(openedSession(shared, rows, "env", "a3")!, live).id).toBe("a3");
    expect(shownThread(openedSession(shared, rows, "env", "t1")!, live).id).toBe("t1");
  });
});
