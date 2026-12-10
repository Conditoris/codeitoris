import type { WaitingView } from "@conditoris/client/board";
import { describe, expect, it } from "vite-plus/test";

import { inboxOrder, inboxState, waitingLine } from "./inboxModel";

const item = (id: string, kind: string, at?: string): WaitingView => ({
  kind,
  id,
  taskId: "k1",
  taskTitle: "Task",
  from: "Bo",
  text: "",
  ...(at === undefined ? {} : { at }),
});

describe("inbox", () => {
  it("says nothing when nothing waits", () => {
    expect(waitingLine([])).toBeNull();
  });

  it("counts questions and handoffs", () => {
    expect(waitingLine([item("q1", "question")])).toBe("1 question waiting on you");
    expect(
      waitingLine([item("q1", "question"), item("q2", "question"), item("h1", "handoff")]),
    ).toBe("2 questions and 1 handoff waiting on you");
  });

  it("counts lease extensions with the rest", () => {
    expect(waitingLine([], 1)).toBe("1 lease extension waiting on you");
    expect(waitingLine([item("q1", "question"), item("h1", "handoff")], 2)).toBe(
      "1 question, 1 handoff and 2 lease extensions waiting on you",
    );
  });

  it("counts actions to confirm first", () => {
    expect(waitingLine([], 0, 1)).toBe("1 action to confirm waiting on you");
    expect(waitingLine([item("q1", "question")], 0, 2)).toBe(
      "2 actions to confirm and 1 question waiting on you",
    );
  });

  it("puts the newest first and undated items last", () => {
    const ordered = inboxOrder([
      item("a", "question"),
      item("b", "question", "2026-12-09T09:00:00Z"),
      item("c", "question", "2026-12-09T10:00:00Z"),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});

describe("inbox state", () => {
  const base = { waiting: null, loadError: null, feed: "connecting", reachable: true } as const;

  it("is loading until the board arrives", () => {
    expect(inboxState(base).kind).toBe("loading");
  });

  it("is unreachable when the first read failed or the backend is down", () => {
    expect(inboxState({ ...base, loadError: "Timed out." })).toEqual({
      kind: "unreachable",
      reason: "Timed out.",
    });
    expect(inboxState({ ...base, reachable: false }).kind).toBe("unreachable");
  });

  it("flags a list that may be stale", () => {
    const loaded = { ...base, waiting: [], feed: "live" } as const;
    expect(inboxState(loaded)).toEqual({ kind: "loaded", waiting: [], staleBecause: null });
    expect(inboxState({ ...loaded, feed: "stale" }).kind).toBe("loaded");
    expect(inboxState({ ...loaded, feed: "stale" })).not.toMatchObject({ staleBecause: null });
  });
});
