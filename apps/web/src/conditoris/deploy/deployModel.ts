/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  ActionKind,
  DeployOverview,
  FailedCheck,
  PendingAction,
  RolloutState,
  ScheduleCheck,
  SentrySignal,
  SmokeResult,
} from "@conditoris/client/deploy";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

export const KIND_LABEL: Record<ActionKind, string> = {
  DEPLOY: "Deploy",
  PROMOTION: "Promotion",
  ROLLBACK: "Rollback",
  HOT_PATCH: "Hot patch",
  DASHBOARD: "Dashboard change",
};

/** Actions someone has to act on: confirm, give the second confirmation, or reschedule. */
export function needsYou(
  actions: ReadonlyArray<PendingAction>,
  now: number,
): ReadonlyArray<PendingAction> {
  return actions
    .filter(
      (action) =>
        !isExpired(action, now) &&
        viewerBlock(action) === null &&
        (action.state === "OPEN" ||
          action.state === "DID_NOT_START" ||
          (action.state === "WAITING_SECOND" && !action.confirmations.some((c) => c.mine))),
    )
    .toSorted((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

/** "23 minutes left", for the countdown on an open action. */
export function timeLeft(expiresAt: string, now: number): string {
  const minutes = Math.floor((Date.parse(expiresAt) - now) / 60_000);
  if (minutes < 1) return "under a minute left";
  if (minutes < 120) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  return `${Math.floor(minutes / 60)} hours left`;
}

export const isExpired = (action: PendingAction, now: number) =>
  action.state === "EXPIRED" ||
  ((action.state === "OPEN" || action.state === "WAITING_SECOND") &&
    Date.parse(action.expiresAt) <= now);

const READING_CAP = 600;

/** The classifier's reading, cut to a length that can't push the backend's findings off screen. */
export function readingText(reasons: string): string {
  const trimmed = reasons.trim();
  return trimmed.length <= READING_CAP ? trimmed : `${trimmed.slice(0, READING_CAP)}...`;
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

export interface ConfirmInput {
  readonly typedEnvironment: string;
  readonly smokeOverrideReason: string;
  readonly rollbackReason: string;
  /** A `datetime-local` value, or null to deploy now. */
  readonly scheduleAt: string | null;
}

/** What still stops the person from confirming, or null when they can. */
/** Why this viewer can never confirm the action, whatever they type. */
export function viewerBlock(action: PendingAction): string | null {
  if (!action.viewerCanDeploy) return "You need deploy on this network to confirm it.";
  if (action.viewerIsProposer) return "You proposed this, so someone else has to confirm it.";
  return null;
}

/** Every environment but development makes the confirmer type its name. */
export const needsTypedEnvironment = (action: PendingAction) =>
  action.environment !== "development";

export function confirmBlocker(
  action: PendingAction,
  input: ConfirmInput,
  now: number,
): string | null {
  const blocked = viewerBlock(action);
  if (blocked !== null) return blocked;
  if (action.confirmations.some((confirmation) => confirmation.mine)) {
    return "You confirmed this already. A second person with deploy has to give the other confirmation.";
  }
  if (action.smokeFailed === true && input.smokeOverrideReason.trim() === "") {
    return "Write why the failed smoke run should be overridden.";
  }
  if (action.kind === "ROLLBACK" && input.rollbackReason.trim() === "") {
    return "Write one line on why you're rolling back.";
  }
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

const CHECK_LABEL: Record<ScheduleCheck, string> = {
  no_watcher: "nobody with deploy confirmed they were watching within 2 hours",
  release_changed: "the release changed after it was confirmed",
  confirmer_lost_deploy: "a confirmer no longer holds deploy",
  newer_release_live: "a newer release went out in the meantime",
  drift_blocks: "new drift blocks it",
  smoke_result_changed: "the smoke result no longer stands",
  players_above_threshold: "too many players were online",
};

export function failedCheckLine(failed: FailedCheck): string {
  return `It didn't start because ${CHECK_LABEL[failed.check]}. ${failed.detail}`;
}

/** Which servers run which release in a job, so a half-done rollout reads at a glance. */
export function serversByRelease(
  rollout: RolloutState,
): ReadonlyArray<{ readonly release: string; readonly servers: ReadonlyArray<string> }> {
  const groups = new Map<string, Array<string>>();
  for (const server of rollout.servers) {
    const release = server.release ?? "Not reporting";
    groups.set(release, [...(groups.get(release) ?? []), server.name]);
  }
  return [...groups.entries()].map(([release, servers]) => ({ release, servers }));
}

/** The one step that can't make a stuck rollout worse. */
export function safeNextStep(rollout: RolloutState): string | null {
  if (rollout.state === "finished" || rollout.state === "running") return null;
  const failed = rollout.servers.filter((server) => server.step === "failed");
  const moved = rollout.servers.filter((server) => server.release === rollout.release).length;
  const back = rollout.previousRelease ?? "the previous release";
  if (failed.length > 0) {
    const names = failed.map((server) => server.name).join(", ");
    return moved === 0
      ? `Find out why ${names} failed before trying again. No server runs ${rollout.release} yet, so players are unaffected.`
      : `Leave the job paused and look at ${names} first. Resume once it reports ${rollout.release}, or roll the ${moved} moved ${moved === 1 ? "server" : "servers"} back to ${back}.`;
  }
  return `Resume to move the rest to ${rollout.release}, or roll the ${moved} moved ${moved === 1 ? "server" : "servers"} back to ${back}.`;
}

/** One line comparing staging with production. */
export function stagingVsProduction(overview: DeployOverview): string | null {
  const find = (name: string) => overview.environments.find((env) => env.environment === name);
  const production = find("production");
  const staging = find("staging");
  if (staging?.release == null) return null;
  if (staging.release === production?.release)
    return "Staging runs the same release as production.";
  const release = overview.releases.find((candidate) => candidate.name === staging.release);
  const smoke = release === undefined ? "" : ` Smoke run: ${SMOKE_LABEL[release.smoke]}.`;
  const behind =
    release?.behindProduction === true
      ? " It was built before a fix that is already live, so it needs a rebuild."
      : "";
  return `Staging is ahead of production with ${staging.release}.${smoke}${behind}`;
}

export const SMOKE_LABEL: Record<SmokeResult, string> = {
  passed: "passed",
  failed: "failed",
  running: "running",
  not_run: "not run",
};

export const SMOKE_PILL: Record<
  SmokeResult,
  { readonly tone: ConnectionTone; readonly glyph: ConnectionGlyph }
> = {
  passed: { tone: "success", glyph: "done" },
  failed: { tone: "error", glyph: "ended" },
  running: { tone: "info", glyph: "in-progress" },
  not_run: { tone: "neutral", glyph: "not-started" },
};

/** The pill for an action's state on its confirm screen and in lists. */
export function actionPill(
  action: PendingAction,
  now: number,
): { readonly tone: ConnectionTone; readonly glyph: ConnectionGlyph; readonly label: string } {
  if (isExpired(action, now)) return { tone: "neutral", glyph: "ended", label: "Expired" };
  switch (action.state) {
    case "OPEN":
      return { tone: "warning", glyph: "attention", label: "Waiting for you" };
    case "WAITING_SECOND":
      return { tone: "info", glyph: "in-progress", label: "Waiting for a second confirmer" };
    case "SCHEDULED":
      return { tone: "info", glyph: "not-started", label: "Scheduled" };
    case "DID_NOT_START":
      return { tone: "error", glyph: "attention", label: "Didn't start" };
    case "EXECUTED":
      return action.outcome?.result === "Failed"
        ? { tone: "error", glyph: "ended", label: "Failed" }
        : { tone: "success", glyph: "done", label: "Started" };
    case "CANCELLED":
      return { tone: "neutral", glyph: "ended", label: "Cancelled" };
    case "EXPIRED":
      return { tone: "neutral", glyph: "ended", label: "Expired" };
  }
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

/** "Error spike, 3 new issues, 1 regression", or null when Sentry saw nothing new. */
export function sentryLine(signal: SentrySignal): string | null {
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  const parts = [
    signal.spike ? "Error spike" : null,
    signal.newIssues === 0 ? null : plural(signal.newIssues, "new issue"),
    signal.regressions === 0 ? null : plural(signal.regressions, "regression"),
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(", ");
}

export const signalFor = (
  signals: ReadonlyArray<SentrySignal>,
  release: string | null | undefined,
  environment: string,
) => signals.find((signal) => signal.release === release && signal.environment === environment);
