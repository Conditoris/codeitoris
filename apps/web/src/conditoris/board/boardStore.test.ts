import type { BoardView, TaskRowView } from "@conditoris/client/board";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { boardApi } from "./boardApi";
import { useBoardStore } from "./boardStore";

const owner = { id: "m-ada", name: "Ada" };

function row(title: string): TaskRowView {
  return {
    id: "t1",
    title,
    project: "acme",
    status: "active",
    owner,
    members: [owner],
    sessionCount: 0,
    sessions: [],
    branches: [],
    tickets: [],
    createdAt: "2026-12-09T09:00:00Z",
    lastActivityAt: "2026-12-09T10:00:00Z",
    mine: true,
    canJoin: false,
  };
}

const snapshot = (title: string): BoardView => ({ waiting: [], mine: [row(title)], team: [] });

afterEach(() => {
  vi.restoreAllMocks();
  useBoardStore.getState().reset();
});

describe("useBoardStore", () => {
  it("keeps a task change that arrives while an older board is loading", async () => {
    let answer: (board: BoardView) => void = () => undefined;
    vi.spyOn(boardApi, "board").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const store = useBoardStore.getState();
    const loaded = store.load();
    store.apply("task", JSON.stringify(row("Renamed")));
    answer(snapshot("Old title"));
    await loaded;
    expect(useBoardStore.getState().board?.mine[0]?.title).toBe("Renamed");
    expect(useBoardStore.getState().changes.t1).toBe(1);
  });

  it("holds events that arrive before the first board", async () => {
    useBoardStore.getState().apply("task_hidden", JSON.stringify({ id: "t1" }));
    vi.spyOn(boardApi, "board").mockResolvedValue(snapshot("Old title"));
    await useBoardStore.getState().load();
    expect(useBoardStore.getState().board?.mine).toEqual([]);
  });
});
