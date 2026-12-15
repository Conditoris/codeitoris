/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  AgentSessionView,
  BoardView,
  TaskRowView,
  WaitingView,
} from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  filterNonRolledBackSubagentShells,
  isSubagentShellActive,
  partitionProjectionSubagents,
} from "@t3tools/client-runtime/state/thread-subagents";
import {
  isListedThreadLineage,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";

import { SHARED_CODE } from "../serverProjects/serverName";
import type { HeaderPick } from "./ContextHeader";

/** What a session can say about itself, most urgent first. */
type SessionStateKind = "waiting" | "failing" | "testing" | "working";

interface SessionState {
  readonly kind: SessionStateKind;
  readonly label: string;
}

export interface SessionRow {
  /** The thread's scoped key, which the page selects by. */
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly title: string;
  readonly backend: AgentSessionView | null;
  readonly states: ReadonlyArray<SessionState>;
  readonly ticket: string | null;
  readonly pullRequest: string | null;
}

interface TaskBlock {
  readonly task: TaskRowView | null;
  readonly rows: ReadonlyArray<SessionRow>;
}

export interface SessionGroup {
  readonly key: string;
  readonly label: string;
  readonly blocks: ReadonlyArray<TaskBlock>;
}

const MAX_UNTASKED = 30;

function threadPullRequest(thread: EnvironmentThreadShell) {
  return thread.pullRequests.find((link) => link.snapshot?.state === "open") ?? null;
}

const pullRequestName = (link: { readonly repository: string; readonly number: number }) =>
  `${link.repository.split("/").at(-1)}#${link.number}`;

/** Every state that applies to the session, most urgent first. */
export function sessionStates(
  thread: EnvironmentThreadShell,
  backend: AgentSessionView | null,
  waiting: ReadonlyArray<WaitingView>,
): ReadonlyArray<SessionState> {
  const states: SessionState[] = [];
  const handoff = backend !== null && waiting.some((item) => item.sessionId === backend.id);
  if (
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    backend?.status === "waiting_on_user" ||
    handoff
  ) {
    states.push({ kind: "waiting", label: "Waiting on you" });
  }
  const failing = thread.pullRequests.find((link) => link.snapshot?.checksState === "failing");
  if (failing !== undefined) {
    states.push({ kind: "failing", label: `Check failing: ${pullRequestName(failing)}` });
  }
  if (backend?.status === "testing") {
    states.push({ kind: "testing", label: "Testing on a dev server" });
  }
  const running =
    thread.runtime?.status === "running" ||
    thread.runtime?.status === "starting" ||
    thread.runtime?.status === "preparing";
  if (running || backend?.status === "working") {
    states.push({ kind: "working", label: "Working" });
  }
  return states;
}

/** The thread each of the viewer's backend sessions is, by thread id. */
export function sessionsByThread(
  sessions: ReadonlyArray<AgentSessionView>,
): ReadonlyMap<string, AgentSessionView> {
  return new Map(
    sessions.flatMap((session) =>
      session.mine && session.thread != null ? [[session.thread, session] as const] : [],
    ),
  );
}

export function findTaskIn(board: BoardView | null, taskId: string | null | undefined) {
  if (board === null || taskId == null) return null;
  return (
    board.mine.find((task) => task.id === taskId) ??
    board.team.flatMap((owner) => owner.tasks).find((task) => task.id === taskId) ??
    null
  );
}

export interface SessionInputs {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly threadKey: (thread: EnvironmentThreadShell) => string;
  readonly projectTitle: (thread: EnvironmentThreadShell) => string;
  readonly sessions: ReadonlyMap<string, AgentSessionView>;
  readonly board: BoardView | null;
}

const isLive = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null && thread.deletedAt === null;

function sessionRow(thread: EnvironmentThreadShell, inputs: SessionInputs): SessionRow {
  const backend = inputs.sessions.get(thread.id) ?? null;
  const task = findTaskIn(inputs.board, backend?.taskId);
  const link = threadPullRequest(thread);
  return {
    key: inputs.threadKey(thread),
    thread,
    title: thread.title.trim() === "" ? "Untitled session" : thread.title,
    backend,
    states: sessionStates(thread, backend, inputs.board?.waiting ?? []),
    ticket: task?.tickets[0] ?? null,
    pullRequest: link === null ? null : pullRequestName(link),
  };
}

/**
 * The viewer's sessions for the header's pickers: every thread with a backend session, then the
 * most recent others.
 */
export function sessionRows(inputs: SessionInputs): ReadonlyArray<SessionRow> {
  const live = inputs.threads.filter(
    (thread) => isLive(thread) && isListedThreadLineage(thread.lineage),
  );
  const linked = live.filter((thread) => inputs.sessions.has(thread.id));
  const others = live
    .filter((thread) => !inputs.sessions.has(thread.id))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_UNTASKED);
  return [...linked, ...others].map((thread) => sessionRow(thread, inputs));
}

const findThread = (
  threads: ReadonlyArray<EnvironmentThreadShell>,
  environmentId: string,
  threadId: string,
) => threads.find((thread) => thread.environmentId === environmentId && thread.id === threadId);

/**
 * The thread the URL names and the session it belongs to. A subagent's thread belongs to the
 * session that started it, directly or through other subagents.
 */
export function openedSession(
  inputs: SessionInputs,
  rows: ReadonlyArray<SessionRow>,
  environmentId: string | undefined,
  threadId: string | undefined,
): { readonly row: SessionRow; readonly thread: EnvironmentThreadShell } | null {
  if (environmentId === undefined || threadId === undefined) return null;
  const thread = findThread(inputs.threads, environmentId, threadId);
  if (thread === undefined || !isLive(thread)) return null;
  let session = thread;
  const seen = new Set<string>();
  while (session.lineage.relationshipToParent === "subagent" && !seen.has(session.id)) {
    seen.add(session.id);
    const parentId = session.lineage.parentThreadId;
    const parent =
      parentId === null ? undefined : findThread(inputs.threads, environmentId, parentId);
    if (parent === undefined) return null;
    session = parent;
  }
  if (!isLive(session) || !isListedThreadLineage(session.lineage)) return null;
  const key = inputs.threadKey(session);
  return { row: rows.find((row) => row.key === key) ?? sessionRow(session, inputs), thread };
}

/**
 * The session's subagents, without those only a rolled-back run started, as the chat view
 * leaves them out. With the session's projection not loaded yet, all of them.
 */
export function liveSubagents(
  shells: ReadonlyArray<OrchestrationV2ThreadShell>,
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "subagents"> | null,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  return filterNonRolledBackSubagentShells(
    shells,
    partitionProjectionSubagents(projection).rolledBackOnlyChildThreadIds,
  );
}

/** The thread to show: the opened subagent while the session still has it, else the session's own. */
export function shownThread(
  opened: { readonly row: SessionRow; readonly thread: EnvironmentThreadShell },
  subagents: ReadonlyArray<Pick<OrchestrationV2ThreadShell, "id">>,
): EnvironmentThreadShell {
  return opened.thread.id === opened.row.thread.id ||
    subagents.some((shell) => shell.id === opened.thread.id)
    ? opened.thread
    : opened.row.thread;
}

export const subagentTitle = (shell: Pick<OrchestrationV2ThreadShell, "title">) =>
  shell.title.trim() || "Untitled subagent";

/** What the agent picker says beside a subagent: whether it is at work, and where. */
function subagentDetail(
  shell: Pick<OrchestrationV2ThreadShell, "activityRunStatus" | "status" | "worktreePath">,
  sessionWorktreePath: string | null,
): string {
  const state = isSubagentShellActive(shell) ? "Working" : "Idle";
  return shell.worktreePath !== null && shell.worktreePath !== sessionWorktreePath
    ? `${state}, own checkout`
    : state;
}

/**
 * The session's main agent and its subagents, each opening its own folder and chat. Empty for
 * a session that never started one.
 */
export function agentPicks(
  session: SessionRow,
  viewingSubagent: boolean,
  subagents: ReadonlyArray<
    Pick<
      OrchestrationV2ThreadShell,
      "id" | "title" | "activityRunStatus" | "status" | "worktreePath"
    >
  >,
  open: (threadId: string) => void,
): ReadonlyArray<HeaderPick> {
  if (subagents.length === 0 && !viewingSubagent) return [];
  return [
    { key: session.key, label: "Main agent", onPick: () => open(session.thread.id) },
    ...subagents.map((shell) => ({
      key: shell.id,
      label: subagentTitle(shell),
      detail: subagentDetail(shell, session.thread.worktreePath),
      onPick: () => open(shell.id),
    })),
  ];
}

function groupOf(
  task: TaskRowView | null,
  projectTitle: string,
): { readonly key: string; readonly label: string } {
  if (task?.project === "global") return { key: "global", label: SHARED_CODE };
  if (task?.network != null) return { key: `network:${task.network}`, label: task.network };
  return { key: `project:${projectTitle}`, label: projectTitle };
}

/** Rows grouped by network, and inside each network under their tasks. */
export function groupSessions(
  rows: ReadonlyArray<SessionRow>,
  inputs: Pick<SessionInputs, "board" | "projectTitle">,
): ReadonlyArray<SessionGroup> {
  const groups = new Map<string, { label: string; blocks: Map<string, SessionRow[]> }>();
  const tasks = new Map<string, TaskRowView | null>();
  for (const row of rows) {
    const task = findTaskIn(inputs.board, row.backend?.taskId);
    const { key, label } = groupOf(task, inputs.projectTitle(row.thread));
    const group = groups.get(key) ?? { label, blocks: new Map() };
    groups.set(key, group);
    const blockKey = task?.id ?? `~${row.key}`;
    tasks.set(blockKey, task);
    group.blocks.set(blockKey, [...(group.blocks.get(blockKey) ?? []), row]);
  }
  return [...groups.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => ({
      key,
      label: group.label,
      blocks: [...group.blocks.entries()].map(([blockKey, blockRows]) => ({
        task: tasks.get(blockKey) ?? null,
        rows: blockRows,
      })),
    }));
}
