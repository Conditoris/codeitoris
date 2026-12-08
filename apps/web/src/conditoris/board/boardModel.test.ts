import type { BoardView, TaskRowView, TaskSessionView } from "@conditoris/client/board";
import { describe, expect, it } from "vite-plus/test";

import {
  claimedPaths,
  latestSummary,
  peopleLine,
  shortAge,
  taskIdForFolder,
  taskPresentation,
  whereLine,
  withoutTask,
  withTask,
} from "./boardModel";

const you = { id: "m-you", name: "Preva1l" };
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
    project: "sunnysmp",
    network: "SunnySMP",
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
      repo: "sunnysmp/survival",
      paths: ["src/shop/"],
      intent: "fix refunds",
      placement: "ok",
      createdAt: "2026-12-09T10:00:00Z",
    };
    const task = row({
      branches: [
        { repo: "sunnysmp/survival", branch: "fix/shop-refund", sessionId: "s1" },
        { repo: "sunnysmp/survival", branch: "fix/shop-refund", sessionId: "s2" },
      ],
      tickets: ["SUN-12"],
      sessions: [session({ claims: [claim] }), session({ id: "s2", claims: [claim] })],
    });
    expect(whereLine(task)).toBe("SunnySMP · fix/shop-refund · SUN-12");
    expect(claimedPaths(task)).toEqual(["sunnysmp/survival/src/shop/"]);
  });

  it("writes ages short", () => {
    const now = Date.parse("2026-12-09T12:00:00Z");
    expect(shortAge("2026-12-09T11:59:40Z", now)).toBe("now");
    expect(shortAge("2026-12-09T11:56:00Z", now)).toBe("4m");
    expect(shortAge("2026-12-09T09:00:00Z", now)).toBe("3h");
    expect(shortAge("2026-12-07T12:00:00Z", now)).toBe("2d");
  });
});

describe("taskIdForFolder", () => {
  it("finds the task of this machine's own session in the folder", () => {
    const base = { memberId: you.id, memberName: you.name, device: "desktop", status: "idle" };
    const sessions = [
      { ...base, id: "a", lastSeenAt: "", mine: false, workingDirectory: "D:/work", taskId: "x" },
      { ...base, id: "b", lastSeenAt: "", mine: true, workingDirectory: "D:/work", taskId: "t1" },
    ];
    expect(taskIdForFolder(sessions, "D:/work")).toBe("t1");
    expect(taskIdForFolder(sessions, "D:/other")).toBeNull();
  });
});
