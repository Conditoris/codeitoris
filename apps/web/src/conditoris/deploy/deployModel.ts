/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ActionKind, PendingActionView, RolloutView } from "@conditoris/client/deploy";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

export const KIND_LABEL: Record<ActionKind, string> = {
  deploy: "Deploy",
  promotion: "Promotion",
  rollback: "Rollback",
  "hot-patch": "Hot patch",
  dashboard: "Dashboard change",
};

export const isExpired = (action: PendingActionView, now: number) =>
  action.state === "expired" || (action.state === "pending" && Date.parse(action.expiresAt) <= now);

/** Pending, in time, and the viewer has not confirmed it yet. */
export const takesConfirmation = (action: PendingActionView, now: number) =>
  action.state === "pending" && !isExpired(action, now) && !action.youConfirmed;

/** Who is looking: the member id and whether they hold `deploy`, each null until known. */
export interface Viewer {
  readonly id: string | null;
  readonly deployer: boolean | null;
}

/**
 * Why this viewer can't act on the action at all, or null. Fails closed: while the viewer's access
 * or id is unknown, nobody gets a control.
 */
export function accessBlock(action: PendingActionView, viewer: Viewer): string | null {
  if (viewer.deployer === null) return "Checking access.";
  if (!viewer.deployer || !action.viewerCanDeploy) {
    return "You need deploy on this network.";
  }
  if (viewer.id === null) return "Checking access.";
  return null;
}

/**
 * Why this viewer can't confirm, whatever they type, or null. Someone who started the action here
 * has read it, so they count as one of two. An agent's proposal has been read by nobody yet, so the
 * member it speaks for can't be one of the two.
 */
export function viewerBlock(action: PendingActionView, viewer: Viewer): string | null {
  const access = accessBlock(action, viewer);
  if (access !== null) return access;
  if (action.youConfirmed) {
    return "You confirmed this already. A second member with deploy has to give the other confirmation.";
  }
  const agentProposed = action.proposer.session != null;
  if (action.required >= 2 && agentProposed && action.proposer.memberId === viewer.id) {
    return "Your agent proposed this, and it needs two confirmers, so two other members with deploy have to confirm it.";
  }
  return null;
}

/** Actions the viewer can move on: confirm one, or say they're watching a scheduled one. */
export function needsYou(
  actions: ReadonlyArray<PendingActionView>,
  now: number,
  viewer: Viewer,
): ReadonlyArray<PendingActionView> {
  return actions
    .filter(
      (action) =>
        (action.state === "watching" && accessBlock(action, viewer) === null) ||
        (takesConfirmation(action, now) && viewerBlock(action, viewer) === null),
    )
    .toSorted((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

/** "23 minutes left", for the countdown on a pending action. */
export function timeLeft(expiresAt: string, now: number): string {
  const minutes = Math.floor((Date.parse(expiresAt) - now) / 60_000);
  if (minutes < 1) return "under a minute left";
  if (minutes < 120) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  return `${Math.floor(minutes / 60)} hours left`;
}

const READING_CAP = 600;

/** The classifier's reasons, cut to a length that can't push the backend's findings off screen. */
export function readingText(reasons: ReadonlyArray<string>): string {
  const joined = reasons.join("\n").trim();
  return joined.length <= READING_CAP ? joined : `${joined.slice(0, READING_CAP)}...`;
}

/** The frozen parameters as label and plain text, in the order the backend sent them. */
export function parameterRows(
  parameters: Readonly<Record<string, unknown>>,
): ReadonlyArray<readonly [string, string]> {
  return Object.entries(parameters).map(([key, value]) => [
    key,
    typeof value === "string" ? value : JSON.stringify(value),
  ]);
}

/** The release whose classification set the action's base requirement, if it names one. */
export function releaseOf(action: PendingActionView): string | null {
  const release = action.parameters["release"];
  return typeof release === "string" && release !== "" ? release : null;
}

/** The backend asks for the environment typed only on production, and never for a dashboard change. */
export const needsTypedEnvironment = (action: PendingActionView) =>
  action.environment === "production" && action.kind !== "dashboard";

/** Scheduling is offered only with a warning, and the backend takes it only before any confirmation. */
export const canSchedule = (action: PendingActionView) =>
  action.warnings.length > 0 && action.confirmations.length === 0;

export interface ConfirmInput {
  readonly typedEnvironment: string;
  /** A `datetime-local` value, or null to start on the last confirmation. */
  readonly scheduleAt: string | null;
}

/**
 * What still stops the person from sending the confirmation, or null when they can. The form shows
 * only once `viewerBlock` is null.
 */
export function confirmBlocker(
  action: PendingActionView,
  input: ConfirmInput,
  now: number,
): string | null {
  if (needsTypedEnvironment(action) && input.typedEnvironment.trim() !== action.environment) {
    return `Type ${action.environment} to confirm.`;
  }
  if (input.scheduleAt !== null) {
    const time = Date.parse(input.scheduleAt);
    if (Number.isNaN(time)) return "Pick a time to schedule it for.";
    if (time <= now) return "Pick a time in the future.";
  }
  return null;
}

type Pill = {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
};

/** The pill for an action's state on its confirm screen and in lists. */
export function actionPill(action: PendingActionView, now: number): Pill {
  if (isExpired(action, now)) return { tone: "neutral", glyph: "ended", label: "Expired" };
  switch (action.state) {
    case "pending":
      return action.confirmations.length === 0
        ? { tone: "warning", glyph: "attention", label: "Waiting for a confirmer" }
        : { tone: "info", glyph: "in-progress", label: "Waiting for a second confirmer" };
    case "scheduled":
      return { tone: "info", glyph: "not-started", label: "Scheduled" };
    case "watching":
      return { tone: "warning", glyph: "attention", label: "Waiting for a watcher" };
    case "ready":
      return { tone: "info", glyph: "in-progress", label: "Starting" };
    case "executed":
      return { tone: "success", glyph: "done", label: "Started" };
    case "failed":
      return { tone: "error", glyph: "ended", label: "Failed" };
    case "rejected":
      return { tone: "neutral", glyph: "ended", label: "Rejected" };
    case "stopped":
      return { tone: "error", glyph: "attention", label: "Didn't start" };
    case "lapsed":
      return { tone: "neutral", glyph: "ended", label: "Lapsed" };
    case "expired":
      return { tone: "neutral", glyph: "ended", label: "Expired" };
  }
}

/** Which servers run which release in a rollout, so a half-done one reads at a glance. */
export function serversByRelease(
  rollout: RolloutView,
): ReadonlyArray<{ readonly release: string; readonly servers: ReadonlyArray<string> }> {
  const groups = new Map<string, Array<string>>();
  for (const server of rollout.servers) {
    groups.set(server.release, [...(groups.get(server.release) ?? []), server.name]);
  }
  return [...groups.entries()].map(([release, servers]) => ({ release, servers }));
}

/** A `datetime-local` value for an ISO time, in the viewer's time zone. */
export function toLocalInput(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MENTION = /@(?:everyone|here)\b|<@[!&]?\d+>|<#\d+>/giu;
const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/gu;
const BARE_LINK = /<?\bhttps?:\/\/\S+>?/giu;

/**
 * A PR title made safe for the players' changelog: no pings and no links, as the backend does for
 * the draft, since anyone with a PR can write one.
 */
export function changelogSafe(title: string): string {
  return title
    .replace(MARKDOWN_LINK, "$1")
    .replace(BARE_LINK, "")
    .replace(MENTION, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Adds a left-out PR as a line at the end of the changelog's General Changes. */
export function addChangelogLine(text: string, line: string): string {
  const lines = text.split("\n");
  const header = lines.findIndex((candidate) => candidate.startsWith("**General Changes**"));
  const entry = `> - ${changelogSafe(line)}`;
  if (header === -1) return `${text}\n\n**General Changes**:\n${entry}`;
  let end = header + 1;
  while (end < lines.length && lines[end]!.startsWith("> ")) end += 1;
  return [...lines.slice(0, end), entry, ...lines.slice(end)].join("\n");
}
