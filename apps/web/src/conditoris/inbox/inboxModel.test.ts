import type { WaitingView } from "@conditoris/client/board";
import { describe, expect, it } from "vite-plus/test";

import { inboxOrder, waitingLine } from "./inboxModel";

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

  it("puts the newest first and undated items last", () => {
    const ordered = inboxOrder([
      item("a", "question"),
      item("b", "question", "2026-12-09T09:00:00Z"),
      item("c", "question", "2026-12-09T10:00:00Z"),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual(["c", "b", "a"]);
  });
});
