/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CodeitorisStatus } from "@conditoris/client/localApi";

export type ConnectionTone = "neutral" | "info" | "success" | "warning" | "error";
export type ConnectionGlyph = "not-started" | "in-progress" | "done" | "attention" | "ended";

export interface ConnectionPresentation {
  readonly label: string;
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
}

/** The pill shown in the sidebar and on the Codeitoris page. */
export function connectionPresentation(
  status: CodeitorisStatus | null,
  loadError: string | null,
): ConnectionPresentation {
  if (status === null) {
    return loadError === null
      ? { label: "Checking", tone: "info", glyph: "in-progress" }
      : { label: "Unavailable", tone: "warning", glyph: "attention" };
  }
  if (status.backendUrl === null) {
    return { label: "Not connected", tone: "neutral", glyph: "not-started" };
  }
  if (status.signIn.phase === "waiting" || status.signIn.phase === "exchanging") {
    return { label: "Connecting", tone: "info", glyph: "in-progress" };
  }
  if (status.reachability?.reachable === false) {
    return { label: "Unreachable", tone: "warning", glyph: "attention" };
  }
  if (status.account.state === "signed-in") {
    return { label: "Connected", tone: "success", glyph: "done" };
  }
  if (status.account.state === "signed-out" && status.account.endedReason !== null) {
    return { label: "Signed out", tone: "error", glyph: "ended" };
  }
  return { label: "Not signed in", tone: "neutral", glyph: "not-started" };
}

/** Whether the server is mid sign-in, so the page polls quickly. */
export function isSigningIn(status: CodeitorisStatus | null): boolean {
  return status?.signIn.phase === "waiting" || status?.signIn.phase === "exchanging";
}

/** "3 minutes ago" style age of a timestamp, for data shown while the backend is unreachable. */
export function describeAge(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return "less than a minute ago";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}
