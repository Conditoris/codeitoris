import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { AgentWork, IdeAgent } from "./ideAgents";
import {
  liveScope,
  liveTree,
  relativeToFolder,
  shortDuration,
  threadActivity,
  workActivity,
} from "./liveActivity";

const FOLDER = "/work/app";
const T0 = Date.parse("2026-12-16T10:00:00.000Z");
const at = (seconds: number) => DateTime.makeUnsafe(T0 + seconds * 1000);

let ordinal = 0;
const item = (
  type: string,
  seconds: number,
  status: string,
  fields: Record<string, unknown> = {},
): ThreadStructureTurnItem =>
  ({
    id: `item-${(ordinal += 1)}`,
    type,
    status,
    title: null,
    ordinal,
    startedAt: at(seconds),
    completedAt: null,
    updatedAt: at(seconds),
    ...fields,
  }) as unknown as ThreadStructureTurnItem;

const agent = (key: string, depth: number, title = key): IdeAgent => ({
  key,
  depth,
  title,
  state: "working",
  target: { kind: "work", work: NO_WORK },
});

const NO_WORK: AgentWork = {
  nodeId: null,
  prompt: null,
  model: null,
  progress: null,
  result: null,
  error: null,
  activity: [],
};

describe("liveScope", () => {
  const agents = [
    agent("main", 0),
    agent("a", 1),
    agent("a1", 2),
    agent("a2", 2),
    agent("b", 1),
    agent("b1", 2),
  ];

  it("takes the shown agent and every subagent under it", () => {
    expect(liveScope(agents, "a").map((entry) => entry.key)).toEqual(["a", "a1", "a2"]);
    expect(liveScope(agents, "main")).toHaveLength(agents.length);
  });

  it("leaves out siblings and their subagents", () => {
    expect(liveScope(agents, "a1").map((entry) => entry.key)).toEqual(["a1"]);
    expect(liveScope(agents, "b").map((entry) => entry.key)).toEqual(["b", "b1"]);
  });

  it("is empty for an agent that is not listed", () => {
    expect(liveScope(agents, "gone")).toEqual([]);
  });
});

describe("relativeToFolder", () => {
  it("strips the folder from absolute paths", () => {
    expect(relativeToFolder("/work/app/src/a.ts", FOLDER)).toBe("src/a.ts");
    expect(relativeToFolder("D:\\Dev\\app\\src\\a.ts", "D:/dev/app")).toBe("src/a.ts");
  });

  it("keeps relative paths and drops paths outside the folder", () => {
    expect(relativeToFolder("./src/a.ts", FOLDER)).toBe("src/a.ts");
    expect(relativeToFolder("/work/application/a.ts", FOLDER)).toBeNull();
    expect(relativeToFolder("/etc/hosts", FOLDER)).toBeNull();
  });
});

describe("threadActivity", () => {
  it("describes the running call and marks the file it is on", () => {
    const activity = threadActivity(
      [
        item("dynamic_tool", 0, "completed", {
          toolName: "Read",
          input: { file_path: "/work/app/src/old.ts" },
        }),
        item("file_change", 5, "running", { fileName: "/work/app/src/foo.ts" }),
      ],
      FOLDER,
    );
    expect(activity.action).toMatchObject({
      text: "Editing src/foo.ts",
      path: "src/foo.ts",
      active: true,
    });
    expect(activity.touches).toEqual([
      { path: "src/foo.ts", kind: "editing", at: T0 + 5000, active: true },
      { path: "src/old.ts", kind: "reading", at: T0, active: false },
    ]);
  });

  it("names commands, searches and reads in plain words", () => {
    const action = (entry: ThreadStructureTurnItem) => threadActivity([entry], FOLDER).action?.text;
    expect(action(item("command_execution", 0, "running", { input: "bun test\n--watch" }))).toBe(
      "Running bun test",
    );
    expect(
      action(
        item("dynamic_tool", 0, "running", { toolName: "Grep", input: { pattern: "login(" } }),
      ),
    ).toBe("Searching for login(");
    expect(
      action(
        item("dynamic_tool", 0, "completed", {
          toolName: "Read",
          input: { file_path: "/elsewhere/notes.md" },
        }),
      ),
    ).toBe("Read notes.md");
    expect(action(item("reasoning", 0, "running", { streaming: true, updatedAt: undefined }))).toBe(
      "Thinking",
    );
  });

  it("says it is waiting for you while a question is open", () => {
    const activity = threadActivity(
      [
        item("user_input_request", 0, "waiting", { questions: [] }),
        item("command_execution", 3, "completed", { input: "ls" }),
      ],
      FOLDER,
    );
    expect(activity.action).toMatchObject({ text: "Waiting for you", active: true });
  });

  it("falls back to the last thing it did once nothing runs", () => {
    const activity = threadActivity(
      [
        item("command_execution", 0, "completed", { input: "bun test" }),
        item("file_change", 9, "completed", {
          fileName: "x",
          changes: [{ operation: "update", path: "src/a.ts" }],
        }),
      ],
      FOLDER,
    );
    expect(activity.action).toMatchObject({ text: "Edited src/a.ts", active: false });
  });

  it("has nothing to say about an empty thread", () => {
    expect(threadActivity([], FOLDER)).toEqual({ action: null, touches: [] });
  });
});

describe("workActivity", () => {
  it("uses the subagent's latest summary, with no file to point at", () => {
    const work = {
      ...NO_WORK,
      progress: "Halfway",
      activity: [{ at: "2026-12-16T10:00:00.000Z", summary: "Reading the auth module" }],
    };
    expect(workActivity(work, true)).toEqual({
      action: { text: "Reading the auth module", path: null, at: T0, active: true },
      touches: [],
    });
    expect(workActivity({ ...NO_WORK, progress: "Halfway" }, false).action?.text).toBe("Halfway");
    expect(workActivity(NO_WORK, false).action).toBeNull();
  });
});

describe("liveTree", () => {
  const touch = (path: string, secondsAgo: number, active = false) => ({
    path,
    kind: "editing" as const,
    at: T0 - secondsAgo * 1000,
    active,
  });

  it("marks touched files with each agent and fades them out over time", () => {
    const tree = liveTree(
      [
        {
          key: "main",
          title: "Main agent",
          colour: 0,
          root: null,
          touches: [touch("src/a.ts", 0, true), touch("src/b.ts", 30), touch("src/c.ts", 120)],
        },
        { key: "s", title: "search", colour: 1, root: null, touches: [touch("src/a.ts", 10)] },
      ],
      T0,
    );
    expect(tree.paths).toEqual(["src/", "src/a.ts", "src/b.ts", "src/c.ts"]);
    expect(tree.marks.get("src/a.ts")?.map((mark) => [mark.initial, mark.tone])).toEqual([
      ["M", "now"],
      ["S", "fresh"],
    ]);
    expect(tree.marks.get("src/b.ts")?.[0]?.tone).toBe("fresh");
    expect(tree.marks.get("src/c.ts")?.[0]?.tone).toBe("fading");
  });

  it("drops files no agent touched in the last five minutes", () => {
    const tree = liveTree(
      [{ key: "main", title: "Main", colour: 0, root: null, touches: [touch("old.ts", 400)] }],
      T0,
    );
    expect(tree.paths).toEqual([]);
  });

  it("puts an agent working in another folder under its own top folder", () => {
    const tree = liveTree(
      [
        {
          key: "w",
          title: "Worker",
          colour: 1,
          root: "wt-7",
          touches: [touch("lib/x.ts", 0, true)],
        },
      ],
      T0,
    );
    expect(tree.paths).toEqual(["wt-7/", "wt-7/lib/", "wt-7/lib/x.ts"]);
    expect(tree.marks.get("wt-7/")?.[0]?.title).toBe("Worker's folder");
  });
});

it("shortDuration rounds down to the largest unit", () => {
  expect(shortDuration(12_400)).toBe("12s");
  expect(shortDuration(4 * 60_000 + 5000)).toBe("4m");
  expect(shortDuration(2 * 3_600_000)).toBe("2h");
  expect(shortDuration(-5)).toBe("0s");
});
