/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";
import type {
  DevServerView,
  FormAnswers,
  LeaseView,
  MineView,
  OperationView,
  QueuedView,
  StateReport,
  StatusView,
} from "./devServerSchemas";

const MINUTE_MS = 60_000;

export type ServerState =
  | { readonly kind: "free" }
  | { readonly kind: "mine"; readonly lease: LeaseView }
  /** Your lease is within 30 minutes of its cap and needs your OK to go on. */
  | { readonly kind: "expiring"; readonly lease: LeaseView }
  | { readonly kind: "teammate"; readonly lease: LeaseView }
  /** Someone else holds it and you wait for it. */
  | { readonly kind: "queued"; readonly lease: LeaseView; readonly place: QueuedView }
  | { readonly kind: "converting" | "resetting"; readonly operation: OperationView };

const isRunning = (operation: OperationView | null | undefined): operation is OperationView =>
  operation != null && operation.finishedAt == null;

/** Your place in a queue that this server serves: one for it by name, or for its gamemode. */
function queuePlace(server: DevServerView, mine: MineView | null): QueuedView | null {
  if (mine === null) return null;
  const gamemode =
    server.network == null || server.gamemode == null
      ? null
      : `${server.network}/${server.gamemode}`;
  return (
    mine.queued.find((place) => place.wanted === server.name || place.wanted === gamemode) ?? null
  );
}

function isMine(lease: LeaseView, mine: MineView | null): boolean {
  return mine?.leases.some((held) => held.id === lease.id) ?? false;
}

export function serverState(server: DevServerView, mine: MineView | null): ServerState {
  if (isRunning(server.operation)) {
    return {
      kind: server.operation.kind === "reset" ? "resetting" : "converting",
      operation: server.operation,
    };
  }
  const lease = server.lease ?? null;
  if (lease !== null && isMine(lease, mine)) {
    return lease.needsExtension ? { kind: "expiring", lease } : { kind: "mine", lease };
  }
  const place = queuePlace(server, mine);
  if (place !== null && lease !== null) return { kind: "queued", lease, place };
  return lease === null ? { kind: "free" } : { kind: "teammate", lease };
}

export type ServerGroup = "yours" | "free" | "in-use";

export function groupOf(server: DevServerView, mine: MineView | null): ServerGroup {
  const lease = server.lease ?? null;
  if ((lease !== null && isMine(lease, mine)) || queuePlace(server, mine) !== null) return "yours";
  return lease === null && !isRunning(server.operation) ? "free" : "in-use";
}

export interface Pill {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
}

export function statePill(state: ServerState): Pill {
  switch (state.kind) {
    case "free":
      return { tone: "success", glyph: "done", label: "Free" };
    case "mine":
      return { tone: "info", glyph: "in-progress", label: "Yours" };
    case "expiring":
      return { tone: "warning", glyph: "attention", label: "Needs your OK" };
    case "teammate":
      return { tone: "neutral", glyph: "in-progress", label: "In use" };
    case "queued":
      return { tone: "neutral", glyph: "not-started", label: `You're #${state.place.position}` };
    case "converting":
      return { tone: "info", glyph: "in-progress", label: "Converting" };
    case "resetting":
      return { tone: "info", glyph: "in-progress", label: "Resetting" };
  }
}

function minutesLeft(iso: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / MINUTE_MS));
}

/** "14:05" in the viewer's time zone. */
export function clockOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** "Mara", "Mara and Jun", "Mara, Jun and 2 more". */
export function namesLine(names: ReadonlyArray<string>): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export function waitingLine(waiting: ReadonlyArray<string>): string {
  if (waiting.length === 0) return "Nobody is waiting for it.";
  return `${namesLine(waiting)} ${waiting.length === 1 ? "is" : "are"} waiting for it.`;
}

/** The one line under a server's name in the list. */
export function rowLine(server: DevServerView, state: ServerState, now: number): string {
  const where = [server.gamemode, `${server.mode} mode`].filter(Boolean).join(" · ");
  switch (state.kind) {
    case "free":
      return where;
    case "mine":
      return `${where} · ${state.lease.purpose} · ${minutesLeft(state.lease.expiresAt, now)}m left`;
    case "expiring":
      return `${where} · reaches its cap at ${clockOf(state.lease.capAt)}`;
    case "teammate":
    case "queued":
      return [where, state.lease.holder, state.lease.purpose].filter(Boolean).join(" · ");
    case "converting":
    case "resetting":
      return `${where} · ${state.operation.by}: ${state.operation.step}`;
  }
}

/** The plain place in line, with who is ahead. */
export function placeLine(place: QueuedView): string {
  const ahead = place.ahead ?? [];
  const wanted = place.wanted.includes("/")
    ? `any ${place.wanted.split("/")[1]} server`
    : place.wanted;
  if (place.position <= 1) return `You're next for ${wanted}.`;
  return `You're #${place.position} for ${wanted}, behind ${namesLine(ahead)}.`;
}

export type ResetBlock = "busy" | "held" | "untracked" | null;

/** Why the person can't reset this server, or null when they can. */
export function resetBlock(server: DevServerView, mine: MineView | null): ResetBlock {
  if (isRunning(server.operation)) return "busy";
  const lease = server.lease ?? null;
  if (lease !== null && !isMine(lease, mine)) return "held";
  if (server.trackedImage == null) return "untracked";
  return null;
}

/** Your leases that need your OK now to go on past their cap. */
export function extensionsDue(mine: MineView | null): ReadonlyArray<LeaseView> {
  return mine?.leases.filter((lease) => lease.needsExtension) ?? [];
}

export const ANSWER_FIELDS = [
  { key: "database", label: "Database" },
  { key: "world", label: "World" },
  { key: "permissions", label: "Permissions" },
  { key: "other", label: "Other" },
] as const satisfies ReadonlyArray<{ key: keyof FormAnswers; label: string }>;

/** Blank answers go as null, which the next reader sees as "nothing reported". */
export function formAnswers(draft: Readonly<Record<keyof FormAnswers, string>>): FormAnswers {
  const answer = (text: string) => (text.trim() === "" ? null : text.trim());
  return {
    database: answer(draft.database),
    world: answer(draft.world),
    permissions: answer(draft.permissions),
    other: answer(draft.other),
  };
}

export type ReportForm = "reset" | "missing" | "nothing" | "filled";

export function reportForm(report: StateReport): ReportForm {
  if (report.how === "reset") return "reset";
  const answers = report.answers ?? null;
  if (answers === null) return "missing";
  const filled = ANSWER_FIELDS.some(({ key }) => (answers[key] ?? "").trim() !== "");
  return filled ? "filled" : "nothing";
}

export function endedLine(how: string): string {
  switch (how) {
    case "released":
      return "released";
    case "cap":
      return "ended at its 2-hour cap with no extension";
    case "reset":
      return "reset";
    default:
      return "ended after 30 quiet minutes";
  }
}

export function shortSha(sha: string | null | undefined): string {
  return sha == null ? "checksum unknown" : sha.slice(0, 12);
}

export function operationLabel(kind: string): string {
  switch (kind) {
    case "to-local":
      return "Converting to local mode";
    case "to-image":
      return "Converting to image mode";
    default:
      return "Resetting to its tracked image";
  }
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** "512 MB", "1.4 GB". */
export function sizeLabel(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
}

/** A restore that has not cleared the panel's restoring flag by then is reported as unknown. */
const RESTORE_TIMEOUT_MS = 15 * 60_000;

export type RestoreStage = "restoring" | "stopped" | "started" | "unknown";

/**
 * Where a restore the person started from here has got to. The panel flags the server as restoring
 * until the files are written and leaves it stopped, so only that flag and the power state are read.
 */
export function restoreStage(
  status: Pick<StatusView, "state" | "restoring">,
  stale: boolean,
  startedAt: number,
  now: number,
): RestoreStage {
  if (stale || status.restoring == null || status.state == null) return "unknown";
  if (status.restoring) return now - startedAt > RESTORE_TIMEOUT_MS ? "unknown" : "restoring";
  return status.state === "offline" ? "stopped" : "started";
}
