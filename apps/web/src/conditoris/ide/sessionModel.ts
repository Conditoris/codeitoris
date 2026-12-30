/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView, BoardView } from "@conditoris/client/board";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts";

export interface SessionRow {
  /** The thread's scoped key, which the page selects by. */
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly title: string;
  readonly backend: AgentSessionView | null;
  readonly ticket: string | null;
  readonly pullRequest: string | null;
}

const MAX_UNTASKED = 30;

function threadPullRequest(thread: EnvironmentThreadShell) {
  return thread.pullRequests.find((link) => link.snapshot?.state === "open") ?? null;
}

const pullRequestName = (link: { readonly repository: string; readonly number: number }) =>
  `${link.repository.split("/").at(-1)}#${link.number}`;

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

function findTaskIn(board: BoardView | null, taskId: string | null | undefined) {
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
    ticket: task?.tickets[0] ?? null,
    pullRequest: link === null ? null : pullRequestName(link),
  };
}

/** The viewer's sessions: every thread with a backend session, then the most recent others. */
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
 * session that started it, directly or through other subagents. A task delegated from a linked
 * environment belongs to the session that delegated it while that session is loaded here.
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
  while (!seen.has(inputs.threadKey(session))) {
    seen.add(inputs.threadKey(session));
    if (session.lineage.relationshipToParent === "subagent") {
      const parentId = session.lineage.parentThreadId;
      const parent =
        parentId === null ? undefined : findThread(inputs.threads, session.environmentId, parentId);
      if (parent === undefined) return null;
      session = parent;
      continue;
    }
    const from = session.delegatedFrom;
    const delegator =
      from == null ? undefined : findThread(inputs.threads, from.environmentId, from.threadId);
    if (delegator === undefined || !isLive(delegator)) break;
    session = delegator;
  }
  if (!isLive(session) || !isListedThreadLineage(session.lineage)) return null;
  const key = inputs.threadKey(session);
  return { row: rows.find((row) => row.key === key) ?? sessionRow(session, inputs), thread };
}
