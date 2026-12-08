import type { ProposalView, SkillView } from "@conditoris/client/memory";
import { describe, expect, it } from "vite-plus/test";

import { canRewrite, diffCounts, diffLines, diskSummary, groupSkills } from "./skillPresentation";

const skill = (overrides: Partial<SkillView> = {}): SkillView => ({
  id: "s1",
  name: "deploy-checklist",
  description: "Walks a release through staging.",
  scope: "network:sunnysmp",
  status: "active",
  version: 3,
  useCount: 63,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...overrides,
});

const proposal = (id: string, overrides: Partial<ProposalView> = {}): ProposalView => ({
  summary: {
    id,
    kind: "new",
    name: id,
    description: "d",
    scope: "global",
    state: "open",
    revision: 1,
    authorName: "Rosa",
    byAgent: false,
    seed: false,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  },
  body: "",
  rationale: "",
  diff: "",
  commands: [],
  votes: [],
  revisions: [],
  discussion: [],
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
      (candidate) => candidate.summary.id !== "not-mine",
    );
    expect(groups.waitingOnYou.map((item) => item.summary.id)).toEqual(["waiting"]);
    expect(groups.open.map((item) => item.summary.id)).toEqual(["voted", "not-mine"]);
    expect(groups.active.map((item) => item.name)).toEqual(["a-skill", "b-skill"]);
    expect(groups.suspended.map((item) => item.id)).toEqual(["c"]);
    expect(groups.retired.map((item) => item.id)).toEqual(["d"]);
  });
});

describe("canRewrite", () => {
  it("lets the proposer, or anyone with develop on a seed proposal, revise an open one", () => {
    const mine = proposal("p").summary;
    expect(canRewrite(mine, "Rosa", false)).toBe(true);
    expect(canRewrite(mine, "Theo", true)).toBe(false);
    const seed = { ...mine, seed: true };
    expect(canRewrite(seed, "Theo", true)).toBe(true);
    expect(canRewrite(seed, "Theo", false)).toBe(false);
    expect(canRewrite({ ...mine, state: "accepted" }, "Rosa", true)).toBe(false);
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
