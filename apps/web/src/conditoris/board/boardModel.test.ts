import type { BoardView, TaskRowView, TaskSessionView } from "@conditoris/client/board";
import { describe, expect, it } from "vite-plus/test";

import {
  besideOrigins,
  claimedPaths,
  handoffCandidates,
  joinCandidates,
  latestSummary,
  peopleLine,
  sessionLabel,
  sessionsWithSubagents,
  shortAge,
  summaryOrigin,
  taskIdForThread,
  taskPresentation,
  titleForUntitledTask,
  UNTITLED_TASK,
  whereLine,
  withoutTask,
  withTask,
} from "./boardModel";

const you = { id: "m-you", name: "Ada" };
const rosa = { id: "m-rosa", name: "Rosa" };
const theo = { id: "m-theo", name: "Theo" };

function session(overrides: Partial<TaskSessionView> = {}): TaskSessionView {
  return {
    id: "s1",
    memberId: you.id,
    memberName: you.name,
    device: "desktop",
    status: "working",
    repos: [],
    lastSeenAt: "2026-12-09T10:00:00Z",
    claims: [],
    ...overrides,
  };
}

function row(overrides: Partial<TaskRowView> = {}): TaskRowView {
  return {
    id: "t1",
    title: "Fix spawn shop refund",
    project: "acme",
    network: "Acme",
    status: "active",
    owner: you,
    members: [you],
    sessionCount: 1,
    sessions: [session()],
    branches: [],
    tickets: [],
    createdAt: "2026-12-09T09:00:00Z",
    lastActivityAt: "2026-12-09T10:00:00Z",
    mine: true,
    canJoin: true,
    ...overrides,
  };
}

const empty: BoardView = { waiting: [], mine: [], team: [] };

describe("withTask", () => {
  it("puts the viewer's task first among theirs when it is the newest", () => {
    const older = row({ id: "t0", lastActivityAt: "2026-12-09T08:00:00Z" });
    const board = withTask({ ...empty, mine: [older] }, row());
    expect(board.mine.map((task) => task.id)).toEqual(["t1", "t0"]);
  });

  it("files a teammate's task under its owner and drops it there once it is no longer active", () => {
    const theirs = row({ owner: theo, members: [theo], mine: false });
    const board = withTask(empty, theirs);
    expect(board.team).toEqual([{ owner: theo, tasks: [theirs] }]);
    expect(withTask(board, { ...theirs, status: "paused" }).team).toEqual([]);
  });

  it("moves a task that changed owner out of the old list", () => {
    const board = withTask(empty, row());
    const handedOver = withTask(board, row({ owner: rosa, mine: false }));
    expect(handedOver.mine).toEqual([]);
    expect(handedOver.team[0]?.owner).toEqual(rosa);
  });
});

describe("withoutTask", () => {
  it("removes the row and any owner left with nothing", () => {
    const theirs = row({ owner: theo, mine: false });
    expect(withoutTask(withTask(empty, theirs), "t1").team).toEqual([]);
  });
});

describe("taskPresentation", () => {
  it("shows the session waiting on its person above one that works", () => {
    const sessions = [
      session({ status: "working" }),
      session({ id: "s2", status: "waiting_on_user" }),
    ];
    expect(taskPresentation(row({ sessions })).label).toBe("Waiting");
  });

  it("uses the task's own state once it is paused or ended", () => {
    expect(taskPresentation(row({ status: "paused" })).label).toBe("Paused");
    expect(taskPresentation(row({ status: "done" })).label).toBe("Done");
    expect(taskPresentation(row({ sessions: [session({ status: "idle" })] })).label).toBe("Idle");
  });
});

describe("peopleLine", () => {
  it("names who works with the viewer on their own task", () => {
    expect(peopleLine(row(), you.id)).toBe("Just you");
    expect(peopleLine(row({ members: [you, rosa] }), you.id)).toBe("with Rosa");
  });

  it("names a teammate's task by its owner, and the viewer when they joined", () => {
    const theirs = row({ owner: theo, members: [theo, you], mine: false });
    expect(peopleLine(theirs, you.id)).toBe("Theo and you");
    expect(peopleLine({ ...theirs, members: [theo, you, rosa] }, you.id)).toBe("Theo and 2 others");
  });
});

describe("row details", () => {
  it("takes the newest summary any session wrote", () => {
    const sessions = [
      session({ summary: "Old note", lastSeenAt: "2026-12-09T09:00:00Z" }),
      session({ id: "s2", summary: "Newer note", lastSeenAt: "2026-12-09T10:00:00Z" }),
      session({ id: "s3", summary: " ", lastSeenAt: "2026-12-09T11:00:00Z" }),
    ];
    expect(latestSummary(row({ sessions }))).toBe("Newer note");
    expect(latestSummary(row())).toBeNull();
  });

  it("says where a task works and which paths it claimed, each once", () => {
    const claim = {
      id: "c1",
      sessionId: "s1",
      repo: "acme/shop",
      paths: ["src/shop/"],
      intent: "fix refunds",
      placement: "ok",
      createdAt: "2026-12-09T10:00:00Z",
    };
    const task = row({
      branches: [
        { repo: "acme/shop", branch: "fix/shop-refund", sessionId: "s1" },
        { repo: "acme/shop", branch: "fix/shop-refund", sessionId: "s2" },
      ],
      tickets: ["ACME-12"],
      sessions: [session({ claims: [claim] }), session({ id: "s2", claims: [claim] })],
    });
    expect(whereLine(task)).toBe("Acme · fix/shop-refund · ACME-12");
    expect(claimedPaths(task)).toEqual(["acme/shop/src/shop/"]);
  });

  it("writes ages short", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(shortAge("2026-12-09T11:59:40Z", now)).toBe("now");
    expect(shortAge("2026-12-09T11:56:00Z", now)).toBe("4m");
    expect(shortAge("2026-12-09T09:00:00Z", now)).toBe("3h");
    expect(shortAge("2026-12-07T12:00:00Z", now)).toBe("2d");
  });
});

describe("taskIdForThread", () => {
  const base = { memberId: you.id, memberName: you.name, device: "desktop", status: "idle" };
  const at = { lastSeenAt: "", workingDirectory: "D:/work" };

  it("finds the task of the thread's own session among sessions in one folder", () => {
    const sessions = [
      { ...base, ...at, id: "a", mine: false, taskId: "x", thread: "thread-1" },
      { ...base, ...at, id: "b", mine: true, taskId: "t1", thread: "thread-1" },
      { ...base, ...at, id: "c", mine: true, taskId: "t2", thread: "thread-2" },
    ];
    expect(taskIdForThread(sessions, "D:/work", "thread-2")).toBe("t2");
    expect(taskIdForThread(sessions, "D:/work", "thread-3")).toBeNull();
    expect(taskIdForThread(sessions, "D:/other", "thread-1")).toBeNull();
  });

  it("falls back to a folder session opened before threads had keys", () => {
    const sessions = [{ ...base, ...at, id: "b", mine: true, taskId: "t1" }];
    expect(taskIdForThread(sessions, "D:/work", "thread-1")).toBe("t1");
  });
});

describe("titleForUntitledTask", () => {
  const untitled = row({ title: UNTITLED_TASK });
  const titled = { title: "Test Reply Check", titleRegeneration: null };

  it("gives an untitled task of the viewer's the chat's generated title", () => {
    expect(titleForUntitledTask(untitled, you.id, titled)).toBe("Test Reply Check");
  });

  it("waits while the chat is still titled with its first prompt", () => {
    const generating = { title: "test reply", titleRegeneration: { requestId: "c1" } };
    expect(titleForUntitledTask(untitled, you.id, generating)).toBeNull();
    expect(titleForUntitledTask(untitled, you.id, { title: "New thread" })).toBeNull();
  });

  it("never names the task after a subagent's chat, since the task is its parent's", () => {
    const subagent = { ...titled, lineage: { relationshipToParent: "subagent" } };
    expect(titleForUntitledTask(untitled, you.id, subagent)).toBeNull();
    const fork = { ...titled, lineage: { relationshipToParent: "fork" } };
    expect(titleForUntitledTask(untitled, you.id, fork)).toBe("Test Reply Check");
  });

  it("leaves a named task, and a teammate's, alone", () => {
    expect(titleForUntitledTask(row({ title: "Refunds" }), you.id, titled)).toBeNull();
    expect(titleForUntitledTask(untitled, theo.id, titled)).toBeNull();
    expect(titleForUntitledTask(untitled, null, titled)).toBeNull();
  });
});

describe("picking a session", () => {
  const base = { memberId: you.id, memberName: you.name, status: "working", mine: true };
  const here = {
    ...base,
    id: "here",
    device: "desk",
    lastSeenAt: "2026-12-09T10:00:00Z",
    taskId: "t1",
  };
  const newer = {
    ...base,
    id: "newer",
    device: "desk",
    lastSeenAt: "2026-12-09T11:00:00Z",
    taskId: "t9",
  };
  const laptop = { ...base, id: "laptop", device: "laptop", lastSeenAt: "2026-12-09T12:00:00Z" };
  const theirs = { ...newer, id: "theirs", mine: false };
  const sessions = [here, newer, laptop, theirs];

  it("joins with the viewer's own sessions on this machine that are not on the task yet", () => {
    expect(joinCandidates(sessions, "desk", "t1").map((session) => session.id)).toEqual(["newer"]);
    expect(joinCandidates(sessions, "desk", "t5").map((session) => session.id)).toEqual([
      "newer",
      "here",
    ]);
  });

  it("never offers a subagent's session, which works for its parent's chat", () => {
    const subagent = { ...newer, id: "subagent", parentSessionId: "here" };
    expect(
      joinCandidates([...sessions, subagent], "desk", "t5").map((session) => session.id),
    ).toEqual(["newer", "here"]);
    const onTask = { ...subagent, taskId: "t1" };
    const handoff = {
      id: "h1",
      what: "Write the tests",
      left: "All of it",
      from: "Rosa",
      fromSessionId: "rosa-session",
      state: "open",
    };
    expect(
      handoffCandidates([here, onTask], "desk", "t1", handoff).map((session) => session.id),
    ).toEqual(["here"]);
  });

  it("takes a handoff only with a session here on the task, and the one it names", () => {
    const handoff = {
      id: "h1",
      what: "Write the tests",
      left: "All of it",
      from: "Rosa",
      fromSessionId: "rosa-session",
      state: "open",
    };
    expect(handoffCandidates(sessions, "desk", "t1", handoff).map((session) => session.id)).toEqual(
      ["here"],
    );
    expect(
      handoffCandidates(sessions, "desk", "t1", { ...handoff, toSessionId: "laptop" }),
    ).toEqual([]);
    expect(
      handoffCandidates(sessions, "desk", "t1", { ...handoff, fromSessionId: "here" }),
    ).toEqual([]);
  });

  it("names a session by its summary, else its folder", () => {
    expect(sessionLabel({ ...here, summary: "Fixing refunds" })).toBe("Fixing refunds");
    expect(sessionLabel({ ...here, workingDirectory: "D:\\work\\shop\\" })).toBe("shop");
    expect(sessionLabel(here)).toBe("A session");
  });
});

describe("summary origins", () => {
  const origin = { link: "https://backend.example.com/s/7Kq2xV", topic: "Border particles" };
  const first = row({ id: "t1", sessions: [session({ id: "s1" })] });
  const other = row({ id: "t2", sessions: [session({ id: "s2" })] });
  const picked = row({
    id: "t3",
    sessions: [session({ id: "s3", fromSummary: origin, linkedSessions: ["s1"] })],
  });

  it("names the summary a task started from", () => {
    expect(summaryOrigin(picked)).toEqual(origin);
    expect(summaryOrigin(first)).toBeNull();
  });

  it("moves a task from a summary to just after its origin", () => {
    const ids = besideOrigins([first, other, picked], (task) => task.sessions).map((t) => t.id);
    expect(ids).toEqual(["t1", "t3", "t2"]);
  });

  it("keeps the order when the origin is not in the list", () => {
    const ids = besideOrigins([other, picked], (task) => task.sessions).map((t) => t.id);
    expect(ids).toEqual(["t2", "t3"]);
  });

  it("keeps sessions linked to each other in place instead of looping", () => {
    const a = session({ id: "a", fromSummary: origin, linkedSessions: ["b"] });
    const b = session({ id: "b", fromSummary: origin, linkedSessions: ["a"] });
    const ids = besideOrigins([a, b], (s) => [s]).map((s) => s.id);
    expect(ids).toEqual(["a", "b"]);
  });
});

describe("subagent sessions", () => {
  const parent = session({
    id: "parent",
    summary: "Fixing refunds",
    lastSeenAt: "2026-12-09T10:00:00Z",
  });
  const child = session({
    id: "child",
    parentSessionId: "parent",
    summary: "Reading the shop code",
    lastSeenAt: "2026-12-09T11:00:00Z",
  });
  const grandchild = session({ id: "grandchild", parentSessionId: "child" });

  it("puts every subagent under the session that started the chain", () => {
    expect(sessionsWithSubagents([child, parent, grandchild])).toEqual([
      { session: parent, subagents: [child, grandchild] },
    ]);
  });

  it("lets a subagent stand alone when its parent is not shown", () => {
    expect(sessionsWithSubagents([child])).toEqual([{ session: child, subagents: [] }]);
  });

  it("prefers the parent's summary over a newer subagent's", () => {
    expect(latestSummary(row({ sessions: [parent, child] }))).toBe("Fixing refunds");
    expect(latestSummary(row({ sessions: [session({ id: "parent" }), child] }))).toBe(
      "Reading the shop code",
    );
  });
});
