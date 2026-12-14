import { describe, expect, it } from "vite-plus/test";

import { makeThreadTasks } from "./threadTasks.ts";

describe("threadTasks", () => {
  it("hands a thread its task once", () => {
    const tasks = makeThreadTasks();
    tasks.remember("thread-1", "task-1");
    expect(tasks.take("thread-1")).toBe("task-1");
    expect(tasks.take("thread-1")).toBeNull();
    expect(tasks.take(null)).toBeNull();
  });

  it("forgets a task after an hour", () => {
    let now = 0;
    const tasks = makeThreadTasks(() => now);
    tasks.remember("thread-1", "task-1");
    now = 61 * 60_000;
    expect(tasks.take("thread-1")).toBeNull();
  });

  it("keeps at most 200 threads, dropping the oldest", () => {
    const tasks = makeThreadTasks();
    for (let index = 0; index <= 200; index++) tasks.remember(`thread-${index}`, `task-${index}`);
    expect(tasks.take("thread-0")).toBeNull();
    expect(tasks.take("thread-200")).toBe("task-200");
  });
});
