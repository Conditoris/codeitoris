import type { AgentSessionView, BoardView, TaskRowView } from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { describe, expect, it } from "vite-plus/test";

import {
  groupSessions,
  type SessionInputs,
  sessionRows,
  sessionsByThread,
  sessionStates,
  teamTasks,
} from "./sessionModel";
import { unreadCount } from "./useUnread";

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
  project: "sunny",
  network: "SunnySMP",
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
  unread: () => 0,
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

describe("session list", () => {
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

  it("groups sessions by network under their tasks, counting teammates' sessions", () => {
    const board: BoardView = {
      waiting: [],
      mine: [
        task("k1", {
          sessions: [
            {
              id: "s1",
              memberId: "me",
              memberName: "Ada",
              device: "d",
              status: "working",
              repos: [],
              lastSeenAt: "",
              claims: [],
            },
            {
              id: "s9",
              memberId: "bo",
              memberName: "Bo",
              device: "d",
              status: "working",
              repos: [],
              lastSeenAt: "",
              claims: [],
            },
          ],
        }),
      ],
      team: [],
    };
    const shared = inputs(
      [thread("t1"), thread("t2")],
      [session("s1", "t1", { taskId: "k1" })],
      board,
    );
    const groups = groupSessions(sessionRows(shared), shared, "network", "me");
    expect(groups.map((group) => group.label)).toEqual(["SunnySMP", "Local project"]);
    expect(groups[0]!.blocks[0]!.task?.id).toBe("k1");
    expect(groups[0]!.blocks[0]!.teammateSessions).toBe(1);
  });

  it("orders status groups by urgency", () => {
    const shared = inputs([thread("t1"), thread("t2", { hasPendingApprovals: true })], [], null);
    const groups = groupSessions(sessionRows(shared), shared, "status", null);
    expect(groups.map((group) => group.label)).toEqual(["Waiting on you", "Idle"]);
  });

  it("lists teammates' active tasks the member does not own", () => {
    const board: BoardView = {
      waiting: [],
      mine: [],
      team: [
        {
          owner: member("bo", "Bo"),
          tasks: [
            task("k2", { mine: false, owner: member("bo", "Bo") }),
            task("k3", { mine: false, status: "done", owner: member("bo", "Bo") }),
          ],
        },
      ],
    };
    expect(teamTasks(board).map((row) => row.id)).toEqual(["k2"]);
  });

  it("counts teammates' messages since the member last opened the session", () => {
    const message = (id: string, sentAt: string, from = "s9") => ({
      id,
      from: "Bo",
      fromSessionId: from,
      toSessionId: "s1",
      kind: "note",
      text: "",
      sentAt,
    });
    const messages = [
      message("m1", "2026-12-09T09:00:00Z"),
      message("m2", "2026-12-09T11:00:00Z"),
      message("m3", "2026-12-09T11:00:00Z", "s1"),
    ];
    expect(unreadCount(messages, "s1", "2026-12-09T10:00:00Z")).toBe(1);
    expect(unreadCount(messages, "s1", undefined)).toBe(2);
  });
});
