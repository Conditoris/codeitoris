/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import {
  promptTitle,
  type RuntimeSubagent,
  type SubagentActivityEntry,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type {
  ThreadSubagentOverviewRow,
  ThreadSubagentsOverview,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  NodeId,
  OrchestrationV2RemoteTaskChild,
  OrchestrationV2Subagent,
  OrchestrationV2TurnItemStatus,
  ThreadId,
} from "@t3tools/contracts";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";
import type { HeaderPick } from "./ContextHeader";
import type { SessionRow } from "./sessionModel";

type AgentState = "working" | "starting" | "needsYou" | "done" | "failed" | "stopped" | "idle";

/** What a subagent with no thread of its own did, as its session's projection records it. */
export interface AgentWork {
  /** The projected subagent, whose turn item holds the full prompt and result. */
  readonly nodeId: NodeId | null;
  readonly prompt: string | null;
  readonly model: string | null;
  readonly progress: string | null;
  readonly result: string | null;
  readonly error: string | null;
  readonly activity: ReadonlyArray<SubagentActivityEntry>;
}

type AgentTarget =
  | { readonly kind: "thread"; readonly environmentId: EnvironmentId; readonly threadId: ThreadId }
  | { readonly kind: "remote"; readonly remote: OrchestrationV2RemoteTaskChild }
  | { readonly kind: "work"; readonly work: AgentWork };

export interface IdeAgent {
  readonly key: string;
  /** 0 for the main agent, 1 for the subagents it started, and so on. */
  readonly depth: number;
  readonly title: string;
  readonly state: AgentState;
  readonly target: AgentTarget;
}

export const MAIN_AGENT_KEY = "main";

const STATE_PRESENTATION: Record<
  AgentState,
  { readonly label: string; readonly tone: ConnectionTone; readonly glyph: ConnectionGlyph }
> = {
  working: { label: "Working", tone: "info", glyph: "in-progress" },
  starting: { label: "Starting", tone: "neutral", glyph: "not-started" },
  needsYou: { label: "Needs you", tone: "warning", glyph: "attention" },
  done: { label: "Done", tone: "success", glyph: "done" },
  failed: { label: "Failed", tone: "error", glyph: "ended" },
  stopped: { label: "Stopped", tone: "neutral", glyph: "ended" },
  idle: { label: "Idle", tone: "neutral", glyph: "not-started" },
};

export const agentStatePresentation = (state: AgentState) => STATE_PRESENTATION[state];

function agentState(status: OrchestrationV2TurnItemStatus, needsYou: boolean): AgentState {
  if (needsYou) return "needsYou";
  switch (status) {
    case "running":
    case "waiting":
      return "working";
    case "pending":
      return "starting";
    case "completed":
      return "done";
    case "failed":
      return "failed";
    case "cancelled":
    case "interrupted":
      return "stopped";
    case "idle":
      return "idle";
  }
}

function mainAgentState(thread: EnvironmentThreadShell): AgentState {
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return "needsYou";
  const status = thread.runtime?.status;
  if (status === "running") return "working";
  if (status === "starting" || status === "preparing") return "starting";
  return "idle";
}

const nonEmpty = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const NO_WORK: AgentWork = {
  nodeId: null,
  prompt: null,
  model: null,
  progress: null,
  result: null,
  error: null,
  activity: [],
};

const projectedWork = (subagent: OrchestrationV2Subagent): AgentWork => ({
  nodeId: subagent.id,
  prompt: nonEmpty(subagent.prompt),
  model: subagent.executedModel ?? subagent.model,
  progress: nonEmpty(subagent.progress),
  result: nonEmpty(subagent.result),
  error: null,
  activity: [],
});

const runtimeWork = (subagent: RuntimeSubagent): AgentWork => ({
  nodeId: null,
  prompt: null,
  model: subagent.model,
  progress: nonEmpty(subagent.progress),
  result: nonEmpty(subagent.result),
  error: nonEmpty(subagent.error),
  activity: subagent.recentActivity,
});

function rowTitle(row: ThreadSubagentOverviewRow): string {
  const { subagent, childShell, workflowGroup } = row;
  return formatSubagentDisplayTitle(
    nonEmpty(workflowGroup?.workflow.workflowName) ??
      nonEmpty(childShell?.title) ??
      nonEmpty(subagent?.title) ??
      (subagent && nonEmpty(subagent.prompt) !== null ? promptTitle(subagent.prompt) : null) ??
      "Subagent",
  );
}

function rowTarget(row: ThreadSubagentOverviewRow, environmentId: EnvironmentId): AgentTarget {
  if (row.subagent?.remoteChild !== undefined) {
    return { kind: "remote", remote: row.subagent.remoteChild };
  }
  if (row.childThreadId !== null) {
    return { kind: "thread", environmentId, threadId: row.childThreadId };
  }
  if (row.workflowGroup !== null) {
    return { kind: "work", work: runtimeWork(row.workflowGroup.workflow) };
  }
  return { kind: "work", work: row.subagent === null ? NO_WORK : projectedWork(row.subagent) };
}

function rowAgent(
  row: ThreadSubagentOverviewRow,
  depth: number,
  environmentId: EnvironmentId,
): IdeAgent {
  const needsYou = row.childShell !== null && subagentRequest(row.childShell) !== null;
  return {
    key: row.key,
    depth,
    title: rowTitle(row),
    state: agentState(row.status, needsYou),
    target: rowTarget(row, environmentId),
  };
}

function memberAgents(
  members: ReadonlyArray<RuntimeSubagent>,
  depth: number,
  environmentId: EnvironmentId,
  overview: ThreadSubagentsOverview,
): IdeAgent[] {
  return members.flatMap((member) => {
    const threadId = member.childThreadId as ThreadId | null;
    const agent: IdeAgent = {
      key: `member:${member.id}`,
      depth,
      title: formatSubagentDisplayTitle(nonEmpty(member.title) ?? "Workflow agent"),
      state: agentState(member.status, false),
      target:
        threadId === null
          ? { kind: "work", work: runtimeWork(member) }
          : { kind: "thread", environmentId, threadId },
    };
    const descendants =
      threadId === null ? [] : (overview.workflowMemberDescendants.get(threadId) ?? []);
    return [agent, ...descendants.map((row) => rowAgent(row, depth + row.depth, environmentId))];
  });
}

/**
 * The session's main agent, then every subagent it started, nested as they were started: threads
 * of their own, tasks on linked environments, subagents the provider ran without a thread, and
 * workflows with their agents. Subagents only a rolled-back run started are already left out of
 * the overview.
 */
export function ideAgents(
  session: SessionRow,
  overview: ThreadSubagentsOverview,
): ReadonlyArray<IdeAgent> {
  const environmentId = session.thread.environmentId;
  const agents: IdeAgent[] = [
    {
      key: MAIN_AGENT_KEY,
      depth: 0,
      title: "Main agent",
      state: mainAgentState(session.thread),
      target: { kind: "thread", environmentId, threadId: session.thread.id },
    },
  ];
  for (const row of overview.rows) {
    agents.push(rowAgent(row, row.depth + 1, environmentId));
    const group = row.workflowGroup;
    if (group === null) continue;
    const members = [...group.phases.flatMap((phase) => phase.members), ...group.unphasedMembers];
    agents.push(...memberAgents(members, row.depth + 2, environmentId, overview));
  }
  return agents;
}

/** The thread an agent runs in, or null for a subagent without one. */
export const targetThread = (target: AgentTarget) =>
  target.kind === "thread"
    ? { environmentId: target.environmentId, threadId: target.threadId }
    : target.kind === "remote"
      ? { environmentId: target.remote.environmentId, threadId: target.remote.threadId }
      : null;

/**
 * The agent the page shows: the work of a threadless subagent the URL names, else the agent
 * whose thread is open, else the main agent.
 */
export function shownAgent(
  agents: ReadonlyArray<IdeAgent>,
  thread: { readonly environmentId: string; readonly id: string },
  agentKey: string | undefined,
): IdeAgent {
  const named =
    agentKey === undefined
      ? undefined
      : agents.find((agent) => agent.key === agentKey && agent.target.kind === "work");
  return (
    named ??
    agents.find((agent) => {
      const target = targetThread(agent.target);
      return target?.environmentId === thread.environmentId && target.threadId === thread.id;
    }) ??
    agents[0]!
  );
}

/**
 * The thread to show: the opened one while it is the session's own or one of its listed
 * subagents' threads, else the session's own. A rolled-back subagent's thread falls back.
 */
export function shownThread(
  opened: { readonly row: SessionRow; readonly thread: EnvironmentThreadShell },
  agents: ReadonlyArray<IdeAgent>,
): EnvironmentThreadShell {
  const listed = agents.some((agent) => {
    const target = targetThread(agent.target);
    return (
      target?.environmentId === opened.thread.environmentId && target.threadId === opened.thread.id
    );
  });
  return listed ? opened.thread : opened.row.thread;
}

/** The header's agent picker: every agent with its state. Empty for a session without subagents. */
export function agentPicks(
  agents: ReadonlyArray<IdeAgent>,
  open: (agent: IdeAgent) => void,
): ReadonlyArray<HeaderPick> {
  if (agents.length < 2) return [];
  return agents.map((agent) => ({
    key: agent.key,
    label: agent.title,
    detail: STATE_PRESENTATION[agent.state].label,
    onPick: () => open(agent),
  }));
}
