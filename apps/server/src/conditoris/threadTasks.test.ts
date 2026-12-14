import { describe, expect, it } from "vite-plus/test";

import { rememberThreadTask, takeThreadTask } from "./threadTasks.ts";

describe("threadTasks", () => {
  it("hands a thread its task once", () => {
    const entries = rememberThreadTask([], "thread-1", "task-1", 0);
    const first = takeThreadTask(entries, "thread-1", 0);
    expect(first.taskId).toBe("task-1");
    expect(takeThreadTask(first.entries, "thread-1", 0).taskId).toBeNull();
  });

  it("keeps the latest task when a thread is told twice", () => {
    const entries = rememberThreadTask(
      rememberThreadTask([], "thread-1", "task-1", 0),
      "thread-1",
      "task-2",
      1,
    );
    expect(entries).toHaveLength(1);
    expect(takeThreadTask(entries, "thread-1", 1).taskId).toBe("task-2");
  });

  it("forgets a task after an hour", () => {
    const entries = rememberThreadTask([], "thread-1", "task-1", 0);
    expect(takeThreadTask(entries, "thread-1", 61 * 60_000)).toEqual({ taskId: null, entries: [] });
  });

  it("keeps at most 200 threads, dropping the oldest", () => {
    let entries = rememberThreadTask([], "thread-0", "task-0", 0);
    for (let index = 1; index <= 200; index++) {
      entries = rememberThreadTask(entries, `thread-${index}`, `task-${index}`, index);
    }
    expect(entries).toHaveLength(200);
    expect(takeThreadTask(entries, "thread-0", 200).taskId).toBeNull();
    expect(takeThreadTask(entries, "thread-200", 200).taskId).toBe("task-200");
  });
});
