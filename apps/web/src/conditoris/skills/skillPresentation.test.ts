import type { ProposalSummaryView, SkillView } from "@conditoris/client/memory";
import { describe, expect, it } from "vite-plus/test";

import { canRewrite, diffCounts, diffLines, diskSummary, groupSkills } from "./skillPresentation";

const skill = (overrides: Partial<SkillView> = {}): SkillView => ({
  id: "s1",
  name: "deploy-checklist",
  description: "Walks a release through staging.",
  scope: "network:north",
  status: "active",
  version: 3,
  useCount: 63,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...overrides,
});

const proposal = (
  id: string,
  overrides: Partial<ProposalSummaryView> = {},
): ProposalSummaryView => ({
  id,
  kind: "new",
  name: id,
  description: "d",
  scope: "global",
  state: "open",
  revision: 1,
  authorName: "Rosa",
  authorId: "rosa",
  myVote: null,
  byAgent: false,
  seed: false,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...overrides,
});

describe("diffLines", () => {
  it("numbers each line in the old and new text from the hunk header", () => {
    const lines = diffLines(
      "@@ -14,3 +14,3 @@\n 1. Deploy to staging.\n-2. Run the smoke test.\n+2. Run the smoke test. Stop if it fails.\n",
    );
    expect(lines).toEqual([
      { kind: "hunk", text: "@@ -14,3 +14,3 @@" },
      { kind: "same", text: "1. Deploy to staging.", oldLine: 14, newLine: 14 },
      { kind: "remove", text: "2. Run the smoke test.", oldLine: 15, newLine: null },
      {
        kind: "add",
        text: "2. Run the smoke test. Stop if it fails.",
        oldLine: null,
        newLine: 15,
      },
    ]);
    expect(diffCounts(lines)).toEqual({ added: 1, removed: 1 });
  });

  it("skips the no-newline marker, which is not a line of the file", () => {
    const lines = diffLines("@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n");
    expect(diffCounts(lines)).toEqual({ added: 1, removed: 1 });
    expect(lines.at(-1)).toEqual({ kind: "add", text: "new", oldLine: null, newLine: 1 });
  });

  it("reads an empty diff as no lines", () => {
    expect(diffLines("")).toEqual([]);
  });
});

describe("groupSkills", () => {
  it("puts proposals the member can still vote on first, and stopped skills apart", () => {
    const voted = proposal("voted", {
      myVote: {
        memberId: "m1",
        memberName: "You",
        revision: 1,
        up: true,
        withdrawn: false,
        counts: true,
        blocking: false,
        at: "2026-12-01T00:00:00Z",
      },
    });
    const groups = groupSkills(
      [
        skill({ id: "a", name: "b-skill" }),
        skill({ id: "b", name: "a-skill" }),
        skill({ id: "c", suspension: { memberName: "Theo", reason: "r", at: "x" } }),
        skill({ id: "d", status: "retired" }),
      ],
      [proposal("waiting"), voted, proposal("not-mine")],
      (candidate) => candidate.id !== "not-mine",
    );
    expect(groups.waitingOnYou.map((item) => item.id)).toEqual(["waiting"]);
    expect(groups.open.map((item) => item.id)).toEqual(["voted", "not-mine"]);
    expect(groups.active.map((item) => item.name)).toEqual(["a-skill", "b-skill"]);
    expect(groups.suspended.map((item) => item.id)).toEqual(["c"]);
    expect(groups.retired.map((item) => item.id)).toEqual(["d"]);
  });

  it("claims no proposal waits on the member when the backend does not say how they voted", () => {
    const { myVote: _, ...older } = proposal("older");
    const groups = groupSkills([], [older], () => true);
    expect(groups.waitingOnYou).toEqual([]);
    expect(groups.open.map((item) => item.id)).toEqual(["older"]);
  });
});

describe("canRewrite", () => {
  it("lets the proposer, or anyone with develop on a seed proposal, revise an open one", () => {
    const mine = proposal("p");
    expect(canRewrite(mine, "rosa", false)).toBe(true);
    expect(canRewrite(mine, "theo", true)).toBe(false);
    const seed = { ...mine, seed: true };
    expect(canRewrite(seed, "theo", true)).toBe(true);
    expect(canRewrite(seed, "theo", false)).toBe(false);
    expect(canRewrite({ ...mine, state: "accepted" }, "rosa", true)).toBe(false);
  });

  it("offers it to nobody when the author's or the member's id is missing", () => {
    const { authorId: _, ...older } = proposal("p");
    expect(canRewrite(older, "rosa", true)).toBe(false);
    expect(canRewrite(proposal("p"), null, true)).toBe(false);
  });
});

describe("diskSummary", () => {
  it("tells a skill that does not reach the member from one with no checkout here", () => {
    expect(diskSummary(skill(), null)).toEqual({ kind: "unknown" });
    expect(diskSummary(skill(), [])).toEqual({ kind: "not-yours" });
    expect(diskSummary(skill(), [{ id: "s1", name: "n", target: "worktree", files: [] }])).toEqual({
      kind: "no-checkout",
    });
    const files = [{ path: "/repo/.claude/skills/n/SKILL.md", state: "missing" as const }];
    expect(diskSummary(skill(), [{ id: "s1", name: "n", target: "worktree", files }])).toEqual({
      kind: "files",
      files,
    });
  });
});
