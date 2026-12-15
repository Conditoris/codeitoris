/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  AgentSessionView,
  HandoffView,
  BoardView,
  OwnerTasksView,
  TaskRowView,
  TaskSessionView,
  WaitingView,
} from "@conditoris/client/board";
import { isSubagentSession } from "@conditoris/client/board";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

const newestFirst = (left: TaskRowView, right: TaskRowView) =>
  Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt);

/** The board with `taskId` dropped from every list, and owners left with no tasks removed. */
export function withoutTask(board: BoardView, taskId: string): BoardView {
  return {
    ...board,
    mine: board.mine.filter((row) => row.id !== taskId),
    team: board.team
      .map((group) => ({ ...group, tasks: group.tasks.filter((row) => row.id !== taskId) }))
      .filter((group) => group.tasks.length > 0),
  };
}

/**
 * The board with a changed row in place of the old one. The viewer's own tasks list every status;
 * the team's list only active ones, grouped by owner, as `GET /v1/board` does.
 */
export function withTask(board: BoardView, row: TaskRowView): BoardView {
  const rest = withoutTask(board, row.id);
  if (row.mine) return { ...rest, mine: [...rest.mine, row].toSorted(newestFirst) };
  if (row.status !== "active") return rest;
  const owned = rest.team.find((group) => group.owner.id === row.owner.id);
  const team: ReadonlyArray<OwnerTasksView> =
    owned === undefined
      ? [...rest.team, { owner: row.owner, tasks: [row] }]
      : rest.team.map((group) =>
          group === owned
            ? { ...group, tasks: [...group.tasks, row].toSorted(newestFirst) }
            : group,
        );
  return { ...rest, team };
}

export function withWaiting(board: BoardView, waiting: ReadonlyArray<WaitingView>): BoardView {
  return { ...board, waiting };
}

export function findTask(board: BoardView | null, taskId: string): TaskRowView | null {
  if (board === null) return null;
  return (
    board.mine.find((row) => row.id === taskId) ??
    board.team.flatMap((group) => group.tasks).find((row) => row.id === taskId) ??
    null
  );
}

export interface TaskPresentation {
  readonly label: string;
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
}

/** One state for the row: the task's own when it ended or paused, else its busiest session's. */
export function taskPresentation(row: TaskRowView): TaskPresentation {
  switch (row.status) {
    case "done":
      return { label: "Done", tone: "success", glyph: "done" };
    case "abandoned":
      return { label: "Dropped", tone: "neutral", glyph: "ended" };
    case "paused":
      return { label: "Paused", tone: "neutral", glyph: "not-started" };
  }
  const statuses = new Set(row.sessions.map((session) => session.status));
  if (statuses.has("waiting_on_user"))
    return { label: "Waiting", tone: "warning", glyph: "attention" };
  if (statuses.has("testing")) return { label: "Testing", tone: "info", glyph: "in-progress" };
  if (statuses.has("working")) return { label: "Working", tone: "neutral", glyph: "in-progress" };
  return { label: "Idle", tone: "neutral", glyph: "not-started" };
}

const SESSION_STATUS: Readonly<Record<string, string>> = {
  working: "working",
  waiting_on_user: "waiting for its person",
  testing: "testing",
  idle: "idle",
  ended: "ended",
};

export function sessionStatusLabel(status: string): string {
  return SESSION_STATUS[status] ?? status;
}

const latestFirst = (left: TaskSessionView, right: TaskSessionView) =>
  Date.parse(right.lastSeenAt) - Date.parse(left.lastSeenAt);

/**
 * The newest summary a session wrote, for the row's second line. A subagent's line only shows when
 * no other session wrote one, since it describes one step of its parent's work.
 */
export function latestSummary(row: TaskRowView): string | null {
  const newest = row.sessions.toSorted(latestFirst);
  const ordered = [
    ...newest.filter((session) => !isSubagentSession(session)),
    ...newest.filter(isSubagentSession),
  ];
  for (const session of ordered) {
    const summary = session.summary?.trim();
    if (summary) return summary;
  }
  return null;
}

/** A session on a task with the subagents it spawned that are on the task too. */
interface SessionWithSubagents {
  readonly session: TaskSessionView;
  readonly subagents: ReadonlyArray<TaskSessionView>;
}

/**
 * The task's sessions with each subagent's session under the session that started the chain. A
 * subagent whose parent is not on the task, or is hidden from the viewer, stands on its own.
 */
export function sessionsWithSubagents(
  sessions: ReadonlyArray<TaskSessionView>,
): ReadonlyArray<SessionWithSubagents> {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const topOf = (session: TaskSessionView): TaskSessionView => {
    let top = session;
    for (let hops = 0; hops < sessions.length; hops++) {
      const parent = top.parentSessionId == null ? undefined : byId.get(top.parentSessionId);
      if (parent === undefined) break;
      top = parent;
    }
    return top;
  };
  const tops = sessions.filter((session) => topOf(session) === session);
  return tops.map((session) => ({
    session,
    subagents: sessions.filter(
      (candidate) => candidate !== session && topOf(candidate) === session,
    ),
  }));
}

function joinNames(names: ReadonlyArray<string>): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names[0]} and ${names.length - 1} others`;
}

/** Who is on a task, as the viewer reads it: "Just you", "with Rosa", or "Theo and Jun". */
export function peopleLine(row: TaskRowView, viewerId: string | null): string {
  const others = row.members.filter((member) => member.id !== viewerId).map((m) => m.name);
  if (row.owner.id === viewerId)
    return others.length === 0 ? "Just you" : `with ${joinNames(others)}`;
  const owner = row.owner.name;
  const helpers = others.filter((name) => name !== owner);
  const viewerHelps = row.members.some((member) => member.id === viewerId);
  const names = [owner, ...(viewerHelps ? ["you"] : []), ...helpers];
  return joinNames(names);
}

/** The person whose avatar stands for the row: the first teammate on the viewer's task, else the owner. */
export function avatarMember(row: TaskRowView, viewerId: string | null) {
  if (row.owner.id !== viewerId) return row.owner;
  return row.members.find((member) => member.id !== viewerId) ?? row.owner;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0]?.slice(0, 2) ?? "?");
  return letters.toUpperCase();
}

/** "now", "4m", "3h", "2d": the age column's short form. */
export function shortAge(iso: string, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** The project, branches, tickets and pull requests a task works on, joined by dots. */
export function whereLine(row: TaskRowView): string {
  const branches = [
    ...new Set(row.branches.map((branch) => branch.branch).filter((name) => name != null)),
  ];
  return [row.network ?? row.project, ...branches, ...row.tickets, ...(row.pullRequests ?? [])]
    .filter((part) => part !== "")
    .join(" · ");
}

// What the backend calls a task before anyone names it.
export const UNTITLED_TASK = "Untitled task";

/**
 * The chat's title for its task, while the task still has no name of its own and the viewer owns
 * it. Null until the chat's generated title has landed, so the task never takes the first prompt
 * the chat is titled with in the meantime. A rename by the owner or the agent always wins. A
 * subagent's chat never names the task, which is its parent's.
 */
export function titleForUntitledTask(
  task: TaskRowView,
  viewerId: string | null,
  thread: {
    readonly title: string;
    readonly titleRegeneration?: unknown;
    readonly lineage?: { readonly relationshipToParent: string | null };
  } | null,
): string | null {
  if (task.owner.id !== viewerId || task.title !== UNTITLED_TASK) return null;
  if (thread === null || thread.titleRegeneration != null) return null;
  if (thread.lineage?.relationshipToParent === "subagent") return null;
  const title = thread.title.trim();
  return title === "" || title === "New thread" || title === UNTITLED_TASK ? null : title;
}

/** Every claimed path on the task, once. */
export function claimedPaths(row: TaskRowView): ReadonlyArray<string> {
  return [
    ...new Set(
      row.sessions.flatMap((session) =>
        session.claims.flatMap((claim) => claim.paths.map((path) => `${claim.repo}/${path}`)),
      ),
    ),
  ];
}

/**
 * The task of the thread's own session, if the backend has one. A session opened before threads had
 * keys is found by its folder instead.
 */
export function taskIdForThread(
  sessions: ReadonlyArray<AgentSessionView>,
  folder: string,
  threadId: string,
): string | null {
  const own = sessions.filter((session) => session.mine && session.workingDirectory === folder);
  const session =
    own.find((candidate) => candidate.thread === threadId) ??
    own.find((candidate) => candidate.thread == null);
  return session?.taskId ?? null;
}

/**
 * The viewer's live sessions on this machine, most recently active first. A subagent's session is
 * left out, since it works for its parent's chat and takes no task or handoff of its own.
 */
function ownSessionsHere(
  sessions: ReadonlyArray<AgentSessionView>,
  deviceLabel: string,
): ReadonlyArray<AgentSessionView> {
  return sessions
    .filter(
      (session) => session.mine && session.device === deviceLabel && !isSubagentSession(session),
    )
    .toSorted((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
}

/**
 * The sessions the viewer can join a task with: their own on this machine that are not on it yet.
 * Joining moves that session and its chat onto the task, on the viewer's own machine and account.
 */
export function joinCandidates(
  sessions: ReadonlyArray<AgentSessionView>,
  deviceLabel: string,
  taskId: string,
): ReadonlyArray<AgentSessionView> {
  return ownSessionsHere(sessions, deviceLabel).filter((session) => session.taskId !== taskId);
}

/**
 * The sessions that can take a handoff: the viewer's own on this machine that are on the task, and
 * only the one it names when it is offered to one session.
 */
export function handoffCandidates(
  sessions: ReadonlyArray<AgentSessionView>,
  deviceLabel: string,
  taskId: string,
  handoff: HandoffView,
): ReadonlyArray<AgentSessionView> {
  return ownSessionsHere(sessions, deviceLabel).filter(
    (session) =>
      session.taskId === taskId &&
      session.id !== handoff.fromSessionId &&
      (handoff.toSessionId == null || session.id === handoff.toSessionId),
  );
}

/** How a session is named in a picker: its summary, else the folder it works in. */
export function sessionLabel(session: AgentSessionView): string {
  const summary = session.summary?.trim();
  if (summary) return summary;
  const folder = session.workingDirectory?.replace(/[\\/]+$/, "");
  return folder ? (folder.split(/[\\/]/).at(-1) ?? folder) : "A session";
}

/** The smart summary a task's sessions started from, for its "from summary" line. */
export function summaryOrigin(row: TaskRowView): { link: string; topic: string } | null {
  return row.sessions.find((session) => session.fromSummary != null)?.fromSummary ?? null;
}

/**
 * Puts each item started from a smart summary right after the item holding a session it is
 * linked to, so the board shows it beside its origin. Everything else keeps its order.
 */
export function besideOrigins<T>(
  items: ReadonlyArray<T>,
  sessionsOf: (item: T) => ReadonlyArray<TaskSessionView>,
): ReadonlyArray<T> {
  const holder = new Map<string, T>();
  for (const item of items) for (const session of sessionsOf(item)) holder.set(session.id, item);
  const originOf = (item: T): T | null => {
    for (const session of sessionsOf(item)) {
      if (session.fromSummary == null) continue;
      for (const linked of session.linkedSessions ?? []) {
        const origin = holder.get(linked);
        if (origin !== undefined && origin !== item) return origin;
      }
    }
    return null;
  };
  const followers = new Map<T, T[]>();
  const placed = new Set<T>();
  for (const item of items) {
    const origin = originOf(item);
    if (origin === null || originOf(origin) === item) continue;
    followers.set(origin, [...(followers.get(origin) ?? []), item]);
    placed.add(item);
  }
  const ordered: T[] = [];
  const visit = (item: T) => {
    if (ordered.includes(item)) return;
    ordered.push(item);
    for (const follower of followers.get(item) ?? []) visit(follower);
  };
  for (const item of items) if (!placed.has(item)) visit(item);
  // A chain of origins that loops back has no start above; keep those items in place.
  for (const item of items) visit(item);
  return ordered;
}
