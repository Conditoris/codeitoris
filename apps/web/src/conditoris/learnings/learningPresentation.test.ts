import type { LearningView } from "@conditoris/client/memory";
import { describe, expect, it } from "vite-plus/test";

import {
  authorLabel,
  chainVerb,
  groupByScope,
  matchesSearch,
  priorityChoices,
  suggestionsOffLine,
  suggestionsStatusLine,
} from "./learningPresentation";

const learning = (overrides: Partial<LearningView> = {}): LearningView => ({
  id: "l1",
  scope: { level: "network", label: "North", network: "north" },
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
    expect(matchesSearch(learning(), "shop.yml north")).toBe(true);
    expect(matchesSearch(learning(), "shop folia")).toBe(false);
  });
});

describe("groupByScope", () => {
  it("puts the widest scope first and keeps the order inside each", () => {
    const at = (id: string, level: string, label: string) =>
      learning({ id, scope: { level, label } });
    const groups = groupByScope([
      at("1", "repo", "acme/claims"),
      at("2", "network", "North"),
      at("3", "global", "All networks"),
      at("4", "network", "East"),
      at("5", "network", "North"),
    ]);
    expect(groups.map(({ label, learnings }) => [label, learnings.map(({ id }) => id)])).toEqual([
      ["All networks", ["3"]],
      ["East", ["4"]],
      ["North", ["2", "5"]],
      ["acme/claims", ["1"]],
    ]);
  });
});

describe("suggestionsOffLine", () => {
  const failure = (status: number, code: string | null) => ({ status, code, detail: "Down." });

  it("names a missing API key as the reason", () => {
    expect(suggestionsOffLine(failure(503, "learning.suggestions-off"))).toBe(
      "Tidy-up suggestions are off because no API key is set on the backend.",
    );
  });

  it("tells a backend without the route apart from one that has them off", () => {
    expect(suggestionsOffLine(failure(404, null))).toContain("has no route for them");
  });

  it("leaves other failures to the caller", () => {
    expect(suggestionsOffLine(failure(500, null))).toBeNull();
    expect(suggestionsOffLine(failure(503, null))).toBe("Tidy-up suggestions are off. Down.");
  });
});

describe("suggestionsStatusLine", () => {
  const view = {
    state: "on",
    running: false,
    suggestions: [],
    spentTodayUsd: 0.4,
    dailyCapUsd: 1,
  } as const;

  it("puts the spend cap first, then a run in progress", () => {
    expect(suggestionsStatusLine({ ...view, state: "cap-reached", running: true })).toContain(
      "spend cap is used up",
    );
    expect(suggestionsStatusLine({ ...view, running: true })).toBe("Looking for suggestions now.");
  });

  it("says when the model last looked, or that it has not yet", () => {
    expect(suggestionsStatusLine(view)).toContain("has not looked yet");
    expect(suggestionsStatusLine({ ...view, lastRunAt: "2026-12-09T10:00:00Z" })).toMatch(
      /^Last looked /,
    );
  });
});
