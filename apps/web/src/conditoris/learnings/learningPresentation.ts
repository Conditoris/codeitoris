/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningView, SuggestionKind, SuggestionsView } from "@conditoris/client/memory";

export const PRIORITY_LABEL: Record<number, string> = {
  1: "Always, in every session's brief",
  2: "When the work matches its triggers",
  3: "Only when an agent searches",
};

export const PRIORITY_SHORT: Record<number, string> = {
  1: "Every session",
  2: "On a match",
  3: "Search only",
};

/**
 * The priorities the member may move a learning to, its current one included. Lowering (a higher
 * number) is open to anyone who can see it. Raising needs `develop` on its scope.
 */
export function priorityChoices(current: number, canRaise: boolean): ReadonlyArray<number> {
  return [1, 2, 3].filter((priority) => priority >= current || canRaise);
}

export function authorLabel(learning: LearningView): string {
  if (learning.mine) return "You";
  if (learning.author.seed === true) return "Seed data";
  return learning.author.name;
}

export function usesLabel(useCount: number): string {
  if (useCount === 0) return "Unused";
  return useCount === 1 ? "1 use" : `${useCount.toLocaleString()} uses`;
}

/** The first link wrote the learning, each later one vetoed the link before it. */
export function chainVerb(link: LearningView, index: number): string {
  return index === 0 || link.kind !== "correction" ? "wrote" : "vetoed";
}

export function matchesSearch(learning: LearningView, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [
    learning.text,
    learning.rationale ?? "",
    learning.scope.label,
    learning.author.name,
    ...learning.triggers,
  ]
    .join("\n")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function secondLookLine(learning: LearningView): string | null {
  switch (learning.secondLook.state) {
    case "waiting":
      return "Waiting for a second look from someone other than its author. It is in use meanwhile.";
    case "given":
      return `${learning.secondLook.byName ?? "A teammate"} gave it a second look.`;
    default:
      return null;
  }
}

/**
 * What the Learnings page says when the backend refuses model suggestions, or null for a failure
 * that is not about them being off.
 */
export function suggestionsOffLine(failure: {
  readonly status: number;
  readonly code: string | null;
  readonly detail: string;
}): string | null {
  if (failure.status === 404) {
    return "Tidy-up suggestions are off: this backend version has no route for them.";
  }
  if (failure.status !== 503) return null;
  switch (failure.code) {
    case "learning.suggestions-off":
      return "Tidy-up suggestions are off because no API key is set on the backend.";
    default:
      return `Tidy-up suggestions are off. ${failure.detail}`;
  }
}

export const SUGGESTION_KIND_LABEL: Record<SuggestionKind, string> = {
  merge: "Say the same thing",
  contradiction: "Disagree",
  stale: "May be stale",
};

const usd = (amount: number) =>
  amount.toLocaleString(undefined, { style: "currency", currency: "USD" });

/** Where the runs stand: held by the spend cap, looking now, or when they last looked. */
export function suggestionsStatusLine(view: SuggestionsView): string {
  if (view.state === "cap-reached") {
    return `Today's ${usd(view.dailyCapUsd)} spend cap is used up, so the rest are looked for after midnight UTC.`;
  }
  if (view.running) return "Looking for suggestions now.";
  if (view.lastRunAt == null)
    return "The model has not looked yet. It looks after learnings are recorded, and weekly.";
  const when = new Date(view.lastRunAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `Last looked ${when}. It looks again after learnings are recorded, and weekly.`;
}
