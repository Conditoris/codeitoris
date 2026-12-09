/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { RefView, StartPlanView, SummaryList } from "@conditoris/client/summaries";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

export const LIST_LABELS: Record<SummaryList, string> = {
  recent: "Recent",
  mine: "Mine",
  shared: "Shared with me",
};

export const LIST_EMPTY: Record<SummaryList, { title: string; description: string }> = {
  recent: {
    title: "No summaries in the last two weeks",
    description:
      'Ask an agent in any chat to "make a smart summary link about" something, and it shows up here.',
  },
  mine: {
    title: "You haven't made a summary yet",
    description:
      'Ask an agent in any chat to "make a smart summary link about" something. It answers with a link you can paste anywhere.',
  },
  shared: {
    title: "Nothing shared with you yet",
    description: "Summaries a teammate sends you show up here once you open their link.",
  },
};

export const isSummaryList = (value: unknown): value is SummaryList =>
  value === "recent" || value === "mine" || value === "shared";

export interface StatePresentation {
  readonly label: string;
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
}

const SESSION_STATES: Record<string, StatePresentation> = {
  working: { label: "Working", tone: "info", glyph: "in-progress" },
  testing: { label: "Testing", tone: "info", glyph: "in-progress" },
  waiting_on_user: { label: "Waiting on its owner", tone: "warning", glyph: "attention" },
  idle: { label: "Idle", tone: "neutral", glyph: "not-started" },
  ended: { label: "Ended", tone: "neutral", glyph: "ended" },
};

const PR_STATES: Record<string, StatePresentation> = {
  open: { label: "Open", tone: "info", glyph: "in-progress" },
  "open, draft": { label: "Draft", tone: "neutral", glyph: "not-started" },
  "open, approved": { label: "Approved", tone: "success", glyph: "done" },
  merged: { label: "Merged", tone: "success", glyph: "done" },
  closed: { label: "Closed", tone: "neutral", glyph: "ended" },
};

const GONE: StatePresentation = { label: "No longer exists", tone: "neutral", glyph: "ended" };

/**
 * A reference's live state as a pill, for the kinds whose states are a short fixed set. Other
 * kinds, such as a branch's "pull request #12 open", read better as plain text, so they get null.
 */
export function refStatePill(ref: RefView): StatePresentation | null {
  if (ref.gone === true) return GONE;
  switch (ref.kind) {
    case "pr":
      return PR_STATES[ref.state] ?? null;
    case "session":
      return SESSION_STATES[ref.state] ?? null;
    case "ticket":
      return ticketState(ref.state);
    default:
      return null;
  }
}

// Linear's workflow states are the team's own names, so only the common words map to a tone.
function ticketState(state: string): StatePresentation {
  const lower = state.toLowerCase();
  if (/done|complete|released|shipped/.test(lower)) {
    return { label: state, tone: "success", glyph: "done" };
  }
  if (/cancel|duplicate|won't/.test(lower))
    return { label: state, tone: "neutral", glyph: "ended" };
  if (/review/.test(lower)) return { label: state, tone: "warning", glyph: "attention" };
  if (/progress|doing|started/.test(lower)) {
    return { label: state, tone: "info", glyph: "in-progress" };
  }
  return { label: state, tone: "neutral", glyph: "not-started" };
}

/** How a reference is named: its live title, else its id, which is all a gone item has. */
export const refTitle = (ref: RefView) => ref.title?.trim() || ref.target;

/** How many references a group shows before "Show all". */
const GROUP_PREVIEW = 8;

export function shownRefs(
  items: ReadonlyArray<RefView>,
  expanded: boolean,
): { readonly shown: ReadonlyArray<RefView>; readonly more: number } {
  if (expanded || items.length <= GROUP_PREVIEW + 2) return { shown: items, more: 0 };
  return { shown: items.slice(0, GROUP_PREVIEW), more: items.length - GROUP_PREVIEW };
}

export const countLabel = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

export function referenceCount(groups: ReadonlyArray<{ readonly items: ReadonlyArray<unknown> }>) {
  return groups.reduce((total, group) => total + group.items.length, 0);
}

const DAY = 24 * 60 * 60 * 1000;

/** When the summary goes, for the line under its topic; null when it lives until deleted. */
export function expiryLine(expiresAt: string | null | undefined, now: number): string | null {
  if (expiresAt == null) return null;
  const at = Date.parse(expiresAt);
  if (Number.isNaN(at)) return null;
  if (at <= now) return "Expired, and about to be removed";
  const days = Math.ceil((at - now) / DAY);
  if (days <= 1) return "Expires within a day";
  return `Expires in ${days} days, on ${new Date(at).toLocaleDateString()}`;
}

/** `YYYY-MM-DD` in local time, as a date input reads it. */
export function dateInputValue(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The end of the picked local day as an ISO instant, or null for a value that is not a date. */
export function expiryFromDateInput(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return null;
  const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
  return Number.isNaN(end.getTime()) ? null : end.toISOString();
}

/** The summary id at the end of its https link, `https://<backend>/s/<id>`. */
export function summaryIdFromLink(link: string): string | null {
  if (!URL.canParse(link)) return null;
  const match = /\/s\/([A-Za-z0-9_-]{1,64})\/?$/.exec(new URL(link).pathname);
  return match?.[1] ?? null;
}

/** Why a pin target will be refused before the backend is asked, or null when it looks right. */
export function pinTargetProblem(kind: "pr" | "ticket", target: string): string | null {
  const value = target.trim();
  if (value === "") return kind === "pr" ? "Name the pull request." : "Name the ticket.";
  if (kind === "pr" && !/^[\w.-]+\/[\w.-]+#\d+$/.test(value)) {
    return "Write the pull request as owner/repo#12.";
  }
  if (kind === "ticket" && !/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(value)) {
    return "Write the ticket as its key, such as ABC-12.";
  }
  return null;
}

/**
 * The first message of a session started from a summary. The agent opens its session with the
 * summary's id, which hands it the narrative and reference ids, and joins the task when asked to.
 */
export function startPrompt(plan: StartPlanView, link: string, join: boolean): string {
  const task = join && plan.joinTask != null ? plan.joinTask : null;
  // Ids only: branch names and titles are teammates' text, and the session gets the summary's
  // references as quoted material from session_open anyway.
  return [
    `Pick up from the smart summary ${link}.`,
    task === null
      ? `Call \`session_open\` with \`fromSummary\` set to \`${plan.summary}\`.`
      : `Call \`session_open\` with \`fromSummary\` set to \`${plan.summary}\` and \`taskId\` set to \`${task.taskId}\`, which puts this session on the task it came from.`,
    "Then tell me in a few lines where things stand and what you would do first.",
  ].join(" ");
}

export type StartRepos =
  | { readonly kind: "all"; readonly repos: ReadonlyArray<string> }
  | {
      readonly kind: "some";
      readonly repos: ReadonlyArray<string>;
      readonly leftOut: ReadonlyArray<string>;
    }
  | { readonly kind: "none"; readonly message: string };

/**
 * Which of the summary's repositories a new chat opens on: all of them when one project on this
 * machine holds them all, else the first one a project holds, naming the rest it leaves out.
 */
export function pickStartRepos(
  names: ReadonlyArray<string>,
  canOpen: (repos: ReadonlyArray<string>) => boolean,
): StartRepos {
  if (names.length === 0) {
    return {
      kind: "none",
      message:
        "This summary names no repository. Open a chat in the project you want and paste the link into it.",
    };
  }
  if (canOpen(names)) return { kind: "all", repos: names };
  const single = names.find((name) => canOpen([name]));
  if (single === undefined) {
    return {
      kind: "none",
      message: `No project on this machine holds ${names.join(", ")}. Add one as a project, then start from here.`,
    };
  }
  return { kind: "some", repos: [single], leftOut: names.filter((name) => name !== single) };
}
