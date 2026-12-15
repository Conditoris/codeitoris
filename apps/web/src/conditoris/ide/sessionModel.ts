/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  AgentSessionView,
  BoardView,
  TaskMemberView,
  TaskRowView,
  WaitingView,
} from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts";

import { SHARED_CODE } from "../serverProjects/serverName";
import type { SessionGrouping } from "./ideLayout";

/** What a session row can say on its one line, most urgent first. */
export type SessionStateKind = "waiting" | "failing" | "testing" | "working";

export interface SessionState {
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
  readonly unread: number;
  readonly ticket: string | null;
  readonly pullRequest: string | null;
  readonly lastActivityAt: string;
}

export interface TaskBlock {
  readonly task: TaskRowView | null;
  readonly rows: ReadonlyArray<SessionRow>;
  /** Teammates' sessions on the task, which open on the task instead of listing here. */
  readonly teammateSessions: number;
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
  readonly unread: (row: {
    readonly key: string;
    readonly backend: AgentSessionView | null;
  }) => number;
}

/** The viewer's sessions: every thread with a backend session, then the most recent others. */
export function sessionRows(inputs: SessionInputs): ReadonlyArray<SessionRow> {
  const waiting = inputs.board?.waiting ?? [];
  const live = inputs.threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      thread.deletedAt === null &&
      isListedThreadLineage(thread.lineage),
  );
  const linked = live.filter((thread) => inputs.sessions.has(thread.id));
  const others = live
    .filter((thread) => !inputs.sessions.has(thread.id))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_UNTASKED);
  return [...linked, ...others].map((thread) => {
    const backend = inputs.sessions.get(thread.id) ?? null;
    const task = findTaskIn(inputs.board, backend?.taskId);
    const link = threadPullRequest(thread);
    const key = inputs.threadKey(thread);
    return {
      key,
      thread,
      title: thread.title.trim() === "" ? "Untitled session" : thread.title,
      backend,
      states: sessionStates(thread, backend, waiting),
      unread: inputs.unread({ key, backend }),
      ticket: task?.tickets[0] ?? null,
      pullRequest: link === null ? null : pullRequestName(link),
      lastActivityAt:
        backend !== null && backend.lastSeenAt > thread.updatedAt
          ? backend.lastSeenAt
          : thread.updatedAt,
    };
  });
}

function groupOf(
  row: SessionRow,
  task: TaskRowView | null,
  grouping: SessionGrouping,
  projectTitle: string,
): { readonly key: string; readonly label: string } {
  if (grouping === "status") {
    const state = row.states[0];
    return state === undefined
      ? { key: "~idle", label: "Idle" }
      : { key: state.kind, label: state.label.split(":")[0]! };
  }
  if (grouping === "ticket") {
    const ticket = row.ticket ?? task?.tickets[0] ?? null;
    return ticket === null ? { key: "~none", label: "No ticket" } : { key: ticket, label: ticket };
  }
  if (task?.project === "global") return { key: "global", label: SHARED_CODE };
  if (task?.network != null) return { key: `network:${task.network}`, label: task.network };
  return { key: `project:${projectTitle}`, label: projectTitle };
}

const STATUS_ORDER = ["waiting", "failing", "testing", "working", "~idle"];

/**
 * Rows grouped by network (or status, or ticket), and inside each group under their tasks. A
 * task's own row counts teammates' sessions, which are not listed.
 */
export function groupSessions(
  rows: ReadonlyArray<SessionRow>,
  inputs: Pick<SessionInputs, "board" | "projectTitle">,
  grouping: SessionGrouping,
  viewerId: string | null,
): ReadonlyArray<SessionGroup> {
  const groups = new Map<string, { label: string; blocks: Map<string, SessionRow[]> }>();
  const tasks = new Map<string, TaskRowView | null>();
  for (const row of rows) {
    const task = findTaskIn(inputs.board, row.backend?.taskId);
    const { key, label } = groupOf(row, task, grouping, inputs.projectTitle(row.thread));
    const group = groups.get(key) ?? { label, blocks: new Map() };
    groups.set(key, group);
    const blockKey = task?.id ?? `~${row.key}`;
    tasks.set(blockKey, task);
    group.blocks.set(blockKey, [...(group.blocks.get(blockKey) ?? []), row]);
  }
  const ordered = [...groups.entries()].toSorted(([a], [b]) =>
    grouping === "status"
      ? STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b)
      : a.startsWith("~") === b.startsWith("~")
        ? a.localeCompare(b)
        : a.startsWith("~")
          ? 1
          : -1,
  );
  return ordered.map(([key, group]) => ({
    key,
    label: group.label,
    blocks: [...group.blocks.entries()].map(([blockKey, blockRows]) => {
      const task = tasks.get(blockKey) ?? null;
      const mine = new Set(blockRows.flatMap((row) => (row.backend ? [row.backend.id] : [])));
      const teammateSessions =
        task === null
          ? 0
          : task.sessions.filter(
              (session) =>
                !mine.has(session.id) &&
                session.memberId !== viewerId &&
                session.status !== "ended",
            ).length;
      return { task, rows: blockRows, teammateSessions };
    }),
  }));
}

/** Teammates' current tasks the viewer can join, newest activity first. */
export function teamTasks(board: BoardView | null): ReadonlyArray<TaskRowView> {
  if (board === null) return [];
  return board.team
    .flatMap((owner) => owner.tasks)
    .filter((task) => !task.mine && task.status === "active")
    .toSorted((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

/** The task's members, the owner first. */
export function taskMembers(task: TaskRowView): ReadonlyArray<TaskMemberView> {
  return [task.owner, ...task.members.filter((member) => member.id !== task.owner.id)];
}
