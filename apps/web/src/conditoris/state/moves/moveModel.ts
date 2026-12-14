/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView, RolloutStateView, SlotView } from "@conditoris/client/deploy";
import type {
  MovePlan,
  MoveStep,
  MoveTime,
  MoveView,
  PipelineNetwork,
  PipelineView,
} from "@conditoris/client/pipeline";

import type { ConnectionGlyph, ConnectionTone } from "../../connectionPresentation";
import { accessBlock, isExpired, type Viewer, viewerBlock } from "../../deploy/deployModel";
import { bundleNames, listOf, type MoveTarget, networkName } from "../pipelineModel";
import { whenLabel } from "../statePresentation";

const unique = <A>(items: ReadonlyArray<A>): ReadonlyArray<A> => [...new Set(items)];

/** A React key for each item from its text, numbered when the same text comes again. */
export function textKeys<A>(
  items: ReadonlyArray<A>,
  text: (item: A) => string,
): ReadonlyArray<{ readonly key: string; readonly item: A }> {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = text(item);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { key: count === 0 ? base : `${base} (${count + 1})`, item };
  });
}

export const bundlesOf = (moves: ReadonlyArray<MoveView>) =>
  unique(moves.flatMap((move) => move.bundles));
export const networksOf = (moves: ReadonlyArray<MoveView>) =>
  unique(moves.map((move) => move.network));

/**
 * What the window shows for a move. `approve` and `watch` wait on this viewer; `waiting` and
 * `scheduled` wait on someone else or on the clock.
 */
export type MovePhase =
  | "approve"
  | "watch"
  | "running"
  | "paused"
  | "waiting"
  | "scheduled"
  | "failed"
  | "stopped"
  | "done";

export function movePhase(move: MoveView, viewer: Viewer, now: number): MovePhase {
  const action = move.action ?? null;
  switch (move.state) {
    case "approval":
      if (action === null) return "waiting";
      if (action.state === "pending" && !isExpired(action, now)) {
        return viewerBlock(action, viewer) === null ? "approve" : "waiting";
      }
      // The action moves on before its move does, so the window follows the action.
      if (action.state === "ready" || action.state === "executed") return "running";
      if (action.state === "scheduled" || action.state === "watching") return "scheduled";
      return action.state === "failed" ? "failed" : "stopped";
    case "scheduled":
      return action?.state === "watching" && accessBlock(action, viewer) === null
        ? "watch"
        : "scheduled";
    case "running":
    case "paused":
    case "done":
    case "failed":
      return move.state;
    case "cancelled":
      return "stopped";
  }
}

const PHASE_ORDER: ReadonlyArray<MovePhase> = [
  "approve",
  "watch",
  "running",
  "paused",
  "waiting",
  "scheduled",
  "failed",
  "stopped",
  "done",
];

/** The phase of several moves in one window: what needs the viewer first, what is over last. */
export function windowPhase(
  moves: ReadonlyArray<MoveView>,
  viewer: Viewer,
  now: number,
): MovePhase {
  const phases = new Set(moves.map((move) => movePhase(move, viewer, now)));
  return PHASE_ORDER.find((phase) => phases.has(phase)) ?? "waiting";
}

/** A stopped move ends `cancelled` like one cancelled before its start, but its action ran. */
const wasStarted = (move: MoveView) =>
  move.action?.state === "executed" || move.steps.some((step) => step.state !== "waiting");

/** Cancel takes back a move nobody started yet. Stop ends one that runs after its current step. */
export const canCancel = (move: MoveView) =>
  move.state === "approval" || move.state === "scheduled";
export const canStop = (move: MoveView) => move.state === "running" || move.state === "paused";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const uncapital = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** "tomorrow 05:00", to follow a word such as "for". */
export const startLabel = (iso: string, now: number) => uncapital(whenLabel(iso, now));

const firstStart = (moves: ReadonlyArray<MoveView>) =>
  moves.map((move) => move.action?.startAt ?? null).find((startAt) => startAt !== null) ?? null;

const firstAttention = (
  moves: ReadonlyArray<MoveView>,
  phase: MovePhase,
  viewer: Viewer,
  now: number,
) =>
  moves
    .filter((move) => movePhase(move, viewer, now) === phase)
    .map((move) => move.attention ?? move.action?.outcome ?? null)
    .find((line) => line !== null) ?? null;

export interface WindowText {
  readonly title: string;
  readonly intro: string;
}

export const REVIEW_TITLE: Record<MoveTarget, string> = {
  staging: "Promote to staging",
  production: "Deploy to production",
};

/** The window's title and first line for moves that have started. */
export function windowText(
  moves: ReadonlyArray<MoveView>,
  phase: MovePhase,
  view: PipelineView,
  viewer: Viewer,
  now: number,
): WindowText {
  const to = moves[0]?.to ?? "staging";
  const production = to === "production";
  const bundles = bundlesOf(moves);
  const names = bundleNames(view, bundles);
  const areIs = bundles.length === 1 ? "is" : "are";
  const startAt = firstStart(moves);
  const attention = firstAttention(moves, phase, viewer, now);
  switch (phase) {
    case "approve": {
      const mine = moves.some((move) => move.action?.proposer.memberId === viewer.id);
      const asker = moves[0]?.action?.proposer.memberName ?? moves[0]?.startedBy ?? "Someone";
      const asked = mine ? "" : `${asker} asked for this. `;
      const when =
        startAt === null ? "It starts once approved." : `It starts ${startLabel(startAt, now)}.`;
      return { title: REVIEW_TITLE[to], intro: `${asked}${when}` };
    }
    case "waiting": {
      const approved = moves.flatMap((move) => move.action?.confirmations ?? []);
      if (approved.length === 0) {
        return { title: "Waiting for approval", intro: "Nothing moves until someone approves it." };
      }
      const you = approved.some((confirmation) => confirmation.memberId === viewer.id);
      return {
        title: "Waiting for a second person",
        intro: `${you ? "You" : approved[0]!.memberName} approved. One more person has to approve before anything restarts.`,
      };
    }
    case "watch":
      return {
        title: "Ready to start",
        intro: "Its time has come. It starts once someone says they are watching.",
      };
    case "scheduled":
      return {
        title: startAt === null ? "Scheduled" : `Scheduled for ${startLabel(startAt, now)}`,
        intro:
          "Someone has to be online in Codeitoris then to start it. The player count is checked again first.",
      };
    case "running":
      return {
        title: `${production ? "Deploying" : "Promoting"} ${names}`,
        intro: production
          ? "It pauses itself if a server does not come back."
          : "You can close this. It keeps going.",
      };
    case "paused":
      return {
        title: `${names} ${areIs} paused`,
        intro: attention ?? "Nothing else restarts until someone resumes it.",
      };
    case "failed":
      return {
        title: `${names} did not reach ${to}`,
        intro: attention ?? "It stopped at the step that failed.",
      };
    case "stopped":
      return moves.some(wasStarted)
        ? { title: `${names} stopped`, intro: attention ?? "Someone stopped it part way." }
        : {
            title: `${names} did not start`,
            intro: attention ?? "Not enough people approved in time. Nothing moved.",
          };
    case "done":
      return {
        title: `${names} ${areIs} ${production ? "in production" : "on staging"}`,
        intro: production
          ? "Every server came back on the new version."
          : "The smoke test passed. Try it on staging yourself, then deploy.",
      };
  }
}

interface Pill {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
}

/** A step's pill while its move runs. The step a pause holds back says so. */
export function stepPill(move: Pick<MoveView, "to" | "state" | "steps">, index: number): Pill {
  const step = move.steps[index]!;
  switch (step.state) {
    case "done":
      return { tone: "success", glyph: "done", label: "Done" };
    case "failed":
      return { tone: "error", glyph: "ended", label: "Failed" };
    case "running":
      return {
        tone: "info",
        glyph: "in-progress",
        label: move.to === "production" ? "Restarting" : "Working",
      };
    case "waiting": {
      const next = move.steps.findIndex((candidate) => candidate.state !== "done");
      const held = move.state === "paused" && next === index;
      return { tone: "neutral", glyph: "not-started", label: held ? "Paused" : "Waiting" };
    }
  }
}

/** Who is on the step's servers and anything else to know, or "" when the backend says neither. */
export function stepNote(step: MoveStep): string {
  const players =
    step.players == null
      ? null
      : step.players === 0
        ? "Nobody online"
        : `${step.players} ${step.players === 1 ? "player" : "players"}`;
  return [players, step.note ?? null].filter((part) => part !== null).join(". ");
}

export interface MoveGroup {
  readonly ids: ReadonlyArray<string>;
  readonly moves: ReadonlyArray<MoveView>;
}

/**
 * The moves to show as under way: every open one, and a failed one until a newer move replaces it.
 * One click on several networks makes a move for each, so those share a row and a window.
 */
export function openMoveGroups(moves: ReadonlyArray<MoveView>): ReadonlyArray<MoveGroup> {
  const replaced = (move: MoveView) =>
    moves.some(
      (other) =>
        other.network === move.network &&
        other.to === move.to &&
        Date.parse(other.createdAt) > Date.parse(move.createdAt),
    );
  const open = moves.filter(
    (move) =>
      ["approval", "scheduled", "running", "paused"].includes(move.state) ||
      (move.state === "failed" && !replaced(move)),
  );
  return groupMoves(open);
}

/** The moves one request started, in the order they first appear. */
export function groupMoves(moves: ReadonlyArray<MoveView>): ReadonlyArray<MoveGroup> {
  const groups = new Map<string, Array<MoveView>>();
  for (const move of moves) groups.set(move.group, [...(groups.get(move.group) ?? []), move]);
  return [...groups.values()].map((group) => ({
    ids: group.map((move) => move.id),
    moves: group,
  }));
}

/** Where a group of moves stands, in a few words for its row. */
export function groupLine(group: MoveGroup, viewer: Viewer, now: number): string {
  const phase = windowPhase(group.moves, viewer, now);
  const lead = group.moves.find((move) => movePhase(move, viewer, now) === phase)!;
  const index = lead.steps.findIndex((step) => step.state !== "done");
  const at =
    index === -1 ? null : `${lead.steps[index]!.name}, ${index + 1} of ${lead.steps.length}`;
  switch (phase) {
    case "approve":
      return "Waiting for your approval";
    case "waiting":
      return (lead.action?.confirmations.length ?? 0) === 0
        ? "Waiting for approval"
        : "Waiting for a second person";
    case "watch":
      return "Waiting for someone to watch it";
    case "scheduled":
      return lead.action?.startAt == null
        ? "Scheduled"
        : `Starts ${startLabel(lead.action.startAt, now)}`;
    case "running":
      return at ?? "Finishing";
    case "paused":
      return at === null ? "Paused" : `Paused at ${uncapital(at)}`;
    case "failed":
      return lead.attention ?? (at === null ? "Failed" : `Failed at ${uncapital(at)}`);
    case "stopped":
      return wasStarted(lead) ? "Stopped" : "Did not start";
    case "done":
      return "Done";
  }
}

/** "Commons to staging on Alpha and Beta". */
export const groupTitle = (group: MoveGroup, view: PipelineView) =>
  `${bundleNames(view, bundlesOf(group.moves))} to ${group.moves[0]!.to} on ${listOf(
    view.networks
      .filter(({ slug }) => networksOf(group.moves).includes(slug))
      .map(({ displayName }) => displayName),
  )}`;

const sameMembers = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.every((item) => b.includes(item));

/**
 * Whether a move that just started is the one its plan showed, so the same click can approve it.
 * Anything the person has not seen yet, a warning included, needs another look first.
 */
export function isAsPlanned(
  move: MoveView,
  action: PendingActionView,
  plan: MovePlan | undefined,
): boolean {
  return (
    plan !== undefined &&
    plan.network === move.network &&
    action.network === move.network &&
    action.environment === move.to &&
    sameMembers(move.bundles, plan.bundles) &&
    move.steps.length === plan.steps.length &&
    move.steps.every((step, index) => step.name === plan.steps[index]!.name) &&
    action.required <= plan.confirmers.confirmers &&
    action.warnings.length === 0
  );
}

const sentence = (text: string) => (/[.!?]$/u.test(text) ? text : `${text}.`);

/** Why the move needs two people, or null when one is enough. */
export function secondPersonLine(confirmers: {
  readonly required: number;
  readonly rules: ReadonlyArray<{ readonly confirmers: number; readonly detail: string }>;
}): string | null {
  if (confirmers.required < 2) return null;
  const reasons = unique(
    confirmers.rules.filter((rule) => rule.confirmers >= 2).map((rule) => sentence(rule.detail)),
  );
  return ["Two people have to approve this.", ...reasons].join(" ");
}

export interface TimeChoice {
  readonly at: string | null;
  readonly label: string;
  /** One line for each network that says something different about this time. */
  readonly notes: ReadonlyArray<string>;
  readonly suggested: boolean;
}

/** The times the plans offer, with the same time on several networks as one choice. */
export function timeChoices(
  plans: ReadonlyArray<MovePlan>,
  networks: ReadonlyArray<PipelineNetwork>,
): ReadonlyArray<TimeChoice> {
  const byTime = new Map<string | null, Array<{ network: string; time: MoveTime }>>();
  for (const plan of plans) {
    for (const time of plan.times) {
      const at = time.at ?? null;
      byTime.set(at, [...(byTime.get(at) ?? []), { network: plan.network, time }]);
    }
  }
  return [...byTime.entries()].map(([at, offers]) => {
    const notes = unique(offers.map(({ time }) => time.note).filter((note) => note !== ""));
    return {
      at,
      label: offers[0]!.time.label,
      notes:
        notes.length < 2
          ? notes
          : offers.map(({ network, time }) => `${networkName(networks, network)}: ${time.note}`),
      suggested: offers.some(({ time }) => time.suggested),
    };
  });
}

export interface Person {
  readonly name: string;
  readonly approved: boolean;
}

/** Who approved the action, then who can give the approval it still needs. */
export function people(action: PendingActionView, network: string): ReadonlyArray<Person> {
  const approved = action.confirmations.map(({ memberName }) => ({
    name: memberName,
    approved: true,
  }));
  if (action.waitingFor === 0) return approved;
  const { asked } = action;
  const name =
    asked.length === 0
      ? `${approved.length === 0 ? "Anyone" : "Someone else"} who can deploy ${network}`
      : asked.length === 1
        ? asked[0]!
        : `${asked.slice(0, -1).join(", ")} or ${asked.at(-1)}`;
  return [...approved, { name, approved: false }];
}

/**
 * The changelog as the window shows it: every line of the Discord text with its markdown marks
 * taken off, so a person still reads all of it before copying.
 */
export function changelogLines(
  text: string,
): ReadonlyArray<{ readonly text: string; readonly heading: boolean }> {
  return text.split("\n").flatMap((raw) => {
    const heading = /^(#{1,3}\s|\*\*)/u.test(raw.trim());
    const line = raw
      .trim()
      .replace(/^(?:#{1,3}|-#)\s+/u, "")
      .replace(/^>\s*(?:-\s*)?/u, "")
      .replace(/\*\*/gu, "")
      .trim();
    return line === "" ? [] : [{ text: heading ? line.replace(/:$/u, "") : line, heading }];
  });
}

/** Production slots that run the release and have one before it to go back to. */
export const rollbackSlots = (
  state: RolloutStateView,
  release: string,
): ReadonlyArray<SlotView & { readonly previous: string }> =>
  state.live.flatMap((slot) =>
    slot.environment === "production" &&
    (slot.release === release || slot.name === release) &&
    slot.previous != null
      ? [{ ...slot, previous: slot.previous }]
      : [],
  );

/** "Survival" for `gamemode:survival`, "Proxies" for `proxies`. */
export const slotLabel = (slot: string) => capital(slot.replace(/^gamemode:/u, ""));

export const ROLLBACK_REASON_MIN = 10;
