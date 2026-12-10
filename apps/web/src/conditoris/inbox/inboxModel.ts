import type { WaitingView } from "@conditoris/client/board";

/**
 * What the header's banner says about the items waiting on the person, or null for none.
 * `extensions` counts leases near their cap that need the person's OK, and `actions` the pending
 * actions they can confirm.
 */
export function waitingLine(
  waiting: ReadonlyArray<WaitingView>,
  extensions = 0,
  actions = 0,
): string | null {
  if (waiting.length === 0 && extensions === 0 && actions === 0) return null;
  const questions = waiting.filter((item) => item.kind === "question").length;
  const handoffs = waiting.length - questions;
  const parts = [
    actions === 0 ? null : `${actions} ${actions === 1 ? "action" : "actions"} to confirm`,
    questions === 0 ? null : `${questions} ${questions === 1 ? "question" : "questions"}`,
    handoffs === 0 ? null : `${handoffs} ${handoffs === 1 ? "handoff" : "handoffs"}`,
    extensions === 0
      ? null
      : `${extensions} lease ${extensions === 1 ? "extension" : "extensions"}`,
  ].filter((part) => part !== null);
  const last = parts.pop();
  return `${parts.length === 0 ? last : `${parts.join(", ")} and ${last}`} waiting on you`;
}

/** Newest first; items without a time go last. */
export function inboxOrder(waiting: ReadonlyArray<WaitingView>): ReadonlyArray<WaitingView> {
  return waiting.toSorted((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

export type InboxState =
  | { readonly kind: "loading" }
  | { readonly kind: "unreachable"; readonly reason: string }
  | {
      readonly kind: "loaded";
      readonly waiting: ReadonlyArray<WaitingView>;
      /** Why the list may be out of date, or null when it is current. */
      readonly staleBecause: string | null;
    };

/** What the inbox can honestly say: nothing yet, why it can't reach the backend, or the list. */
export function inboxState(input: {
  readonly waiting: ReadonlyArray<WaitingView> | null;
  readonly loadError: string | null;
  readonly feed: "off" | "connecting" | "live" | "stale";
  readonly reachable: boolean;
}): InboxState {
  if (input.waiting === null) {
    if (!input.reachable) {
      return { kind: "unreachable", reason: "Codeitoris can't reach your team's backend." };
    }
    return input.loadError === null
      ? { kind: "loading" }
      : { kind: "unreachable", reason: input.loadError };
  }
  const staleBecause = !input.reachable
    ? "Codeitoris can't reach your team's backend, so this list may be out of date."
    : input.loadError !== null || input.feed === "stale"
      ? "Reconnecting, so this list may be out of date."
      : null;
  return { kind: "loaded", waiting: input.waiting, staleBecause };
}
