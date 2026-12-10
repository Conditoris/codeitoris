/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  EnvironmentHealthView,
  NetworkOverviewView,
  ReleaseSignalView,
  ReleaseView,
  SmokeRun,
} from "@conditoris/client/deploy";

import { whenLabel } from "../state/statePresentation";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "112 players online. Production deploys are warned above 80 players and 18:00 to 22:00 Europe/London." */
export function limitsLine(overview: NetworkOverviewView): string {
  const players =
    overview.playersOnline == null
      ? "Players online unknown."
      : `${plural(overview.playersOnline, "player", "players")} online.`;
  const warnings = [
    overview.playerThreshold == null
      ? null
      : `above ${plural(overview.playerThreshold, "player", "players")}`,
    overview.peakHours == null
      ? null
      : `${overview.peakHours.from} to ${overview.peakHours.to} ${overview.peakHours.zone}`,
  ].filter((part) => part !== null);
  return warnings.length === 0
    ? players
    : `${players} Production deploys are warned ${warnings.join(" and ")}.`;
}

/** "4 servers reporting, 1 quiet, last heard Today 14:02", or null when nothing has reported. */
export function healthLine(health: EnvironmentHealthView, now: number): string | null {
  if (health.serversReporting === 0 && health.serversSilent === 0) return null;
  const reporting = `${plural(health.serversReporting, "server", "servers")} reporting`;
  if (health.serversSilent === 0) return reporting;
  const since =
    health.staleSince == null ? "" : `, last heard ${whenLabel(health.staleSince, now)}`;
  return `${reporting}, ${health.serversSilent} quiet${since}`;
}

type Tone = "info" | "warning" | "error" | "success" | "neutral";

export const SMOKE_PILL: Record<SmokeRun["state"], { tone: Tone; label: string }> = {
  pending: { tone: "info", label: "Smoke test running" },
  passed: { tone: "success", label: "Smoke test passed" },
  failed: { tone: "error", label: "Smoke test failed" },
};

/** What a production deploy of the release needs now, in one line. */
export function productionLine(release: ReleaseView): string {
  if (release.production.blocked != null) return release.production.blocked;
  return release.production.confirmers >= 2
    ? "Production needs two confirmers."
    : "Production needs one confirmer.";
}

export const SIGNAL_PILL: Record<ReleaseSignalView["verdict"], { tone: Tone; label: string }> = {
  clear: { tone: "success", label: "No new errors" },
  noisy: { tone: "warning", label: "New errors" },
  spike: { tone: "error", label: "Error spike" },
  "not-configured": { tone: "neutral", label: "No Sentry project" },
  unknown: { tone: "neutral", label: "No reading" },
};

/** "2 new, 1 regressed, 0 spiking", or null when there is nothing to count. */
export function signalCounts(signal: ReleaseSignalView): string | null {
  if (signal.verdict === "not-configured" || signal.verdict === "unknown") return null;
  return `${signal.newIssues} new, ${signal.regressions} regressed, ${signal.spikes} spiking`;
}

/**
 * The Sentry origin to link to, or null. Only an https origin with nothing after it, exactly as the
 * backend writes it, so a bad answer can't send the member anywhere else.
 */
export function sentryOrigin(sentryUrl: string | null | undefined): string | null {
  if (sentryUrl == null || !URL.canParse(sentryUrl)) return null;
  const url = new URL(sentryUrl);
  if (url.protocol !== "https:" || url.origin !== sentryUrl) return null;
  return url.origin;
}
