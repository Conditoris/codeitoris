import type { WaitingView } from "@conditoris/client/board";

/** What the header's banner says about the items waiting on the person, or null for none. */
export function waitingLine(waiting: ReadonlyArray<WaitingView>): string | null {
  if (waiting.length === 0) return null;
  const questions = waiting.filter((item) => item.kind === "question").length;
  const handoffs = waiting.length - questions;
  const parts = [
    questions === 0 ? null : `${questions} ${questions === 1 ? "question" : "questions"}`,
    handoffs === 0 ? null : `${handoffs} ${handoffs === 1 ? "handoff" : "handoffs"}`,
  ].filter((part) => part !== null);
  return `${parts.join(" and ")} waiting on you`;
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
