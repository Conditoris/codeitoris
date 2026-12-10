/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ClientActivityView, LocalInstance, LiveView } from "@conditoris/client/testpilot";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

/** A client the TestPilot tab can show: one running here, or a teammate's through the backend. */
export type LiveTarget =
  | { readonly kind: "local"; readonly key: string; readonly instance: LocalInstance }
  | { readonly kind: "remote"; readonly key: string; readonly activity: ClientActivityView };

export interface LivePresentation {
  readonly label: string;
  readonly detail: string;
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  /** Whether there is a game window to show. */
  readonly video: boolean;
}

const IN_GAME = "in_game";
const WAITING_FOR_ACCOUNT = "waiting_for_account";
const WAITING_FOR_SLOT = "waiting_for_slot";

/** Clients here first, then teammates' clients in game, then sessions waiting for one. */
export function liveTargets(
  instances: ReadonlyArray<LocalInstance>,
  live: LiveView | null,
): ReadonlyArray<LiveTarget> {
  const localAccounts = new Set(instances.map((instance) => instance.account.toLowerCase()));
  const local: Array<LiveTarget> = instances.map((instance) => ({
    kind: "local",
    key: `local:${instance.id}`,
    instance,
  }));
  const remote = (live?.clients ?? [])
    .filter((entry) => !localAccounts.has((entry.account ?? "").toLowerCase()))
    .map((entry, index): LiveTarget => ({
      kind: "remote",
      key: `remote:${entry.uuid ?? entry.sessionId ?? index}`,
      activity: entry,
    }));
  const rank = (target: LiveTarget) =>
    target.kind === "local" ? 0 : target.activity.state === IN_GAME ? 1 : 2;
  return [...local, ...remote].toSorted((a, b) => rank(a) - rank(b));
}

export function targetName(target: LiveTarget): string {
  return target.kind === "local"
    ? target.instance.account
    : (target.activity.account ?? target.activity.member);
}

function presentLocal(instance: LocalInstance): LivePresentation {
  if (instance.phase === "starting") {
    return {
      label: "Starting",
      detail: `Starting the game as ${instance.account}. The first start downloads the game and can take a few minutes.`,
      tone: "info",
      glyph: "in-progress",
      video: false,
    };
  }
  if (instance.phase === "crashed") {
    return {
      label: "Crashed",
      detail: instance.error ?? "The game closed.",
      tone: "error",
      glyph: "ended",
      video: false,
    };
  }
  if (instance.connection === "playing") {
    return {
      label: "Connected",
      detail: instance.address === null ? "In game." : `In game on ${instance.address}.`,
      tone: "success",
      glyph: "done",
      video: true,
    };
  }
  if (instance.connection === "connecting" || instance.connection === "configuring") {
    return {
      label: "Joining",
      detail: instance.address === null ? "Joining a server." : `Joining ${instance.address}.`,
      tone: "info",
      glyph: "in-progress",
      video: true,
    };
  }
  return {
    label: "Disconnected",
    detail: "The game is running but not on a server.",
    tone: "neutral",
    glyph: "not-started",
    video: true,
  };
}

function presentRemote(activity: ClientActivityView): LivePresentation {
  const account = activity.account ?? "an account";
  const queue = activity.position == null ? "" : ` Number ${activity.position} in the queue.`;
  switch (activity.state) {
    case IN_GAME:
      return {
        label: "Connected",
        detail: `${activity.member}'s agent, on ${activity.address ?? "a dev server"}: ${activity.purpose}`,
        tone: "success",
        glyph: "done",
        video: true,
      };
    case WAITING_FOR_ACCOUNT:
      return {
        label: "Waiting for the account",
        detail: `${activity.member}'s session waits for ${account}.${queue}`,
        tone: "neutral",
        glyph: "not-started",
        video: false,
      };
    case WAITING_FOR_SLOT:
      return {
        label: "Waiting for a slot",
        detail: `${activity.member} holds ${account} and waits for a free game slot on their machine.${queue}`,
        tone: "neutral",
        glyph: "not-started",
        video: false,
      };
    default:
      return {
        label: "Disconnected",
        detail: `${activity.member} holds ${account}, and it is not in game.`,
        tone: "neutral",
        glyph: "not-started",
        video: false,
      };
  }
}

export function presentTarget(target: LiveTarget): LivePresentation {
  return target.kind === "local" ? presentLocal(target.instance) : presentRemote(target.activity);
}

/** Position, open screen and the last chat lines from a relayed `/state`, where it has them. */
export function stateSummary(state: Record<string, unknown> | null): ReadonlyArray<{
  readonly label: string;
  readonly value: string;
}> {
  if (state === null) return [];
  const rows: Array<{ label: string; value: string }> = [];
  const player = asRecord(state.player);
  const position = asRecord(player?.position) ?? player;
  const [x, y, z] = [position?.x, position?.y, position?.z];
  if (typeof x === "number" && typeof y === "number" && typeof z === "number") {
    rows.push({ label: "Position", value: [x, y, z].map((n) => n.toFixed(1)).join(", ") });
  }
  const screen = asRecord(state.screen);
  const screenName = screen?.title ?? screen?.class;
  rows.push({
    label: "Screen",
    value: typeof screenName === "string" && screenName !== "" ? screenName : "none",
  });
  const chat = Array.isArray(state.chat) ? state.chat : [];
  const lines = chat
    .map((line: unknown) =>
      typeof line === "string" ? line : (asRecord(line)?.text ?? asRecord(line)?.message),
    )
    .filter((line): line is string => typeof line === "string" && line !== "")
    .slice(-3);
  if (lines.length > 0) rows.push({ label: "Chat", value: lines.join("\n") });
  return rows;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
