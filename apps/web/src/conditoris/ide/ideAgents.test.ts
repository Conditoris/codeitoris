import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { deriveThreadSubagentsOverview } from "@t3tools/client-runtime/state/thread-subagents";
import {
  EnvironmentId,
  NodeId,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  ThreadId,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it, vi } from "vite-plus/test";

import { agentPicks, ideAgents, MAIN_AGENT_KEY, shownAgent, shownThread } from "./ideAgents";
import { liveScope } from "./liveActivity";
import type { SessionRow } from "./sessionModel";

const ENV = EnvironmentId.make("env");
const at = DateTime.makeUnsafe("2026-12-15T00:00:00.000Z");

const sessionThread = {
  environmentId: ENV,
  id: ThreadId.make("t1"),
  title: "Fix the login page",
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "t1" },
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  runtime: { status: "running" },
} as unknown as EnvironmentThreadShell;

const session = {
  key: "env:t1",
  thread: sessionThread,
  title: sessionThread.title,
  backend: null,
  states: [],
  ticket: null,
  pullRequest: null,
} satisfies SessionRow;

const shell = (id: string, parent: string, status: string, title = `Agent ${id}`) =>
  ({
    id: ThreadId.make(id),
    title,
    status,
    activityRunStatus: null,
    lineage: { parentThreadId: parent, relationshipToParent: "subagent", rootThreadId: "t1" },
  }) as unknown as OrchestrationV2ThreadShell;

const subagent = (
  id: string,
  overrides: Partial<OrchestrationV2Subagent> = {},
): OrchestrationV2Subagent => ({
  id: NodeId.make(id),
  threadId: ThreadId.make("t1"),
  runId: RunId.make("r2"),
  parentNodeId: NodeId.make("root"),
  origin: "provider_native",
  createdBy: "agent",
  driver: ProviderDriverKind.make("claudeAgent"),
  providerInstanceId: ProviderInstanceId.make("claude"),
  providerThreadId: null,
  childThreadId: null,
  nativeTaskRef: null,
  prompt: "Find every caller of login()",
  title: null,
  model: "claude-haiku",
  status: "completed",
  result: "Three callers, all in auth/.",
  startedAt: null,
  completedAt: null,
  updatedAt: at,
  ...overrides,
});

const runs = [
  { id: RunId.make("r1"), status: "rolled_back" },
  { id: RunId.make("r2"), status: "completed" },
] as never;

const agentsOf = (
  shells: ReadonlyArray<OrchestrationV2ThreadShell>,
  subagents: ReadonlyArray<OrchestrationV2Subagent>,
) =>
  ideAgents(
    session,
    deriveThreadSubagentsOverview({
      currentThreadId: sessionThread.id,
      projection: { runs, subagents },
      shells,
    }),
  );

describe("IDE agents", () => {
  it("lists the main agent alone for a session without subagents", () => {
    const agents = agentsOf([], []);
    expect(agents.map((agent) => [agent.key, agent.title, agent.state])).toEqual([
      [MAIN_AGENT_KEY, "Main agent", "working"],
    ]);
    expect(agentPicks(agents, () => undefined)).toEqual([]);
  });

  it("lists subagents with a thread, without one, and on a linked environment", () => {
    const agents = agentsOf(
      [shell("a1", "t1", "completed", "Search the repo"), shell("a2", "a1", "running")],
      [
        subagent("native"),
        subagent("remote", {
          origin: "app_owned",
          status: "running",
          title: "Run the e2e suite",
          remoteChild: {
            environmentId: EnvironmentId.make("linked"),
            threadId: ThreadId.make("far"),
            label: "Build box",
          },
        }),
      ],
    );
    const byTitle = new Map(agents.map((agent) => [agent.title, agent]));

    expect(byTitle.get("Search the repo")).toMatchObject({
      depth: 1,
      state: "done",
      target: { kind: "thread", environmentId: ENV, threadId: "a1" },
    });
    expect(byTitle.get("Agent a2")).toMatchObject({ depth: 2, state: "working" });
    expect(byTitle.get("Find every caller of login()")).toMatchObject({
      depth: 1,
      state: "done",
      target: {
        kind: "work",
        work: { nodeId: "native", result: "Three callers, all in auth/.", model: "claude-haiku" },
      },
    });
    expect(byTitle.get("Run the e2e suite")?.target).toMatchObject({
      kind: "remote",
      remote: { environmentId: "linked", threadId: "far" },
    });
  });

  it("nests a delegated task's own tasks and subagents under it, at any depth", () => {
    const agents = agentsOf(
      [
        shell("d1", "t1", "completed", "Orchestrate the split"),
        shell("d1a", "d1", "completed", "Carve the mail module"),
        shell("d1a1", "d1a", "completed", "Review the carve"),
        shell("d1b", "d1", "completed", "Carve the quest module"),
        shell("t1s", "t1", "completed", "Map the data layer"),
      ],
      [
        subagent("delegated", {
          origin: "app_owned",
          childThreadId: ThreadId.make("d1"),
          title: "Orchestrate the split",
        }),
        subagent("task", { childThreadId: ThreadId.make("t1s"), title: "Map the data layer" }),
      ],
    );
    const depths = new Map(agents.map((agent) => [agent.title, agent.depth]));
    expect(depths).toEqual(
      new Map([
        ["Main agent", 0],
        ["Orchestrate the split", 1],
        ["Carve the mail module", 2],
        ["Review the carve", 3],
        ["Carve the quest module", 2],
        ["Map the data layer", 1],
      ]),
    );
    const orchestrator = agents.find((agent) => agent.title === "Orchestrate the split")!;
    expect(
      liveScope(agents, orchestrator.key)
        .map((agent) => agent.title)
        .toSorted(),
    ).toEqual([
      "Carve the mail module",
      "Carve the quest module",
      "Orchestrate the split",
      "Review the carve",
    ]);
  });

  it("leaves out a subagent only a rolled-back run started, with the subagents under it", () => {
    const agents = agentsOf(
      [shell("a1", "t1", "completed"), shell("a2", "a1", "completed"), shell("a3", "t1", "idle")],
      [
        subagent("gone", { runId: RunId.make("r1"), childThreadId: ThreadId.make("a1") }),
        subagent("kept", { childThreadId: ThreadId.make("a3"), title: "Kept" }),
      ],
    );
    expect(agents.map((agent) => agent.title)).toEqual(["Main agent", "Agent a3"]);
  });

  it("nests a workflow's agents under it, opening a thread where an agent has one", () => {
    const agents = agentsOf(
      [],
      [
        subagent("wf", {
          status: "running",
          workflow: {
            name: "Review the diff",
            phases: [],
            agents: [
              {
                index: 0,
                label: "Read the tests",
                state: "completed",
                childThreadId: ThreadId.make("m1"),
              },
              { index: 1, label: "Check types", state: "running" },
            ],
          },
        }),
      ],
    );
    expect(agents.map((agent) => [agent.title, agent.depth, agent.target.kind])).toEqual([
      ["Main agent", 0, "thread"],
      ["Review the diff", 1, "work"],
      ["Read the tests", 2, "thread"],
      ["Check types", 2, "work"],
    ]);
  });
});

describe("shown agent", () => {
  const agents = agentsOf([shell("a1", "t1", "completed")], [subagent("native")]);
  const native = agents.find((agent) => agent.target.kind === "work")!;

  it("shows a threadless subagent the URL names, else the agent whose thread is open", () => {
    expect(shownAgent(agents, sessionThread, native.key)).toBe(native);
    expect(shownAgent(agents, { environmentId: ENV, id: "a1" }, undefined).title).toBe("Agent a1");
    expect(shownAgent(agents, sessionThread, "missing").key).toBe(MAIN_AGENT_KEY);
  });

  it("shows the session's own thread in place of a thread it no longer lists", () => {
    const subagentThread = { ...sessionThread, id: ThreadId.make("a1") };
    const rolledBack = { ...sessionThread, id: ThreadId.make("a9") };
    expect(shownThread({ row: session, thread: subagentThread }, agents).id).toBe("a1");
    expect(shownThread({ row: session, thread: rolledBack }, agents).id).toBe("t1");
  });

  it("offers every agent in the header's picker, with its state", () => {
    const open = vi.fn();
    const picks = agentPicks(agents, open);
    expect(picks.map((pick) => [pick.label, pick.detail])).toEqual([
      ["Main agent", "Working"],
      ["Find every caller of login()", "Done"],
      ["Agent a1", "Done"],
    ]);
    picks[1]!.onPick();
    expect(open).toHaveBeenCalledWith(native);
  });
});
