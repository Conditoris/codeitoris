import type { LearningView } from "@conditoris/client/memory";
import { describe, expect, it } from "vite-plus/test";

import { authorLabel, chainVerb, matchesSearch, priorityChoices } from "./learningPresentation";

const learning = (overrides: Partial<LearningView> = {}): LearningView => ({
  id: "l1",
  scope: { level: "network", label: "SunnySMP", network: "sunnysmp" },
  kind: "fact",
  text: "The spawn shop reloads prices with /shop reload prices.",
  rationale: "Edits to shop.yml do nothing until then.",
  triggers: ["shop.yml"],
  priority: 2,
  status: "live",
  author: { name: "Rosa", memberId: "m1" },
  evidence: [],
  createdAt: "2026-12-01T00:00:00Z",
  useCount: 17,
  tokens: 22,
  cost: 374,
  secondLook: { state: "not_needed" },
  mine: false,
  ...overrides,
});

describe("priorityChoices", () => {
  it("lets anyone lower a learning but only develop raise it", () => {
    expect(priorityChoices(2, false)).toEqual([2, 3]);
    expect(priorityChoices(2, true)).toEqual([1, 2, 3]);
    expect(priorityChoices(3, false)).toEqual([3]);
  });
});

describe("authorLabel", () => {
  it("names the viewer and the seed import plainly", () => {
    expect(authorLabel(learning({ mine: true }))).toBe("You");
    expect(authorLabel(learning({ author: { name: "seed", seed: true } }))).toBe("Seed data");
    expect(authorLabel(learning())).toBe("Rosa");
  });
});

describe("chainVerb", () => {
  it("says the first link wrote it and each correction after vetoed", () => {
    expect(chainVerb(learning(), 0)).toBe("wrote");
    expect(chainVerb(learning({ kind: "correction" }), 1)).toBe("vetoed");
  });
});

describe("matchesSearch", () => {
  it("needs every word somewhere in the text, reason, scope, author or triggers", () => {
    expect(matchesSearch(learning(), "")).toBe(true);
    expect(matchesSearch(learning(), "SHOP rosa")).toBe(true);
    expect(matchesSearch(learning(), "shop.yml sunnysmp")).toBe(true);
    expect(matchesSearch(learning(), "shop folia")).toBe(false);
  });
});
