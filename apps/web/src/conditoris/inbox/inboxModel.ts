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
