/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningView } from "@conditoris/client/memory";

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
