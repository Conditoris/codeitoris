import type { PendingActionView, RolloutView } from "@conditoris/client/deploy";
import { describe, expect, it } from "vite-plus/test";

import {
  actionPill,
  addChangelogLine,
  canSchedule,
  changelogSafe,
  confirmBlocker,
  isExpired,
  needsYou,
  parameterRows,
  readingText,
  releaseOf,
  serversByRelease,
  timeLeft,
  viewerBlock,
} from "./deployModel";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const ME = "m-me";
const VIEWER = { id: ME, deployer: true };

const action = (overrides: Partial<PendingActionView> = {}): PendingActionView => ({
  id: "a1",
  kind: "deploy",
  network: "north",
  environment: "development",
  state: "pending",
  summary: "Deploy R to development",
  proposer: { memberId: "m-robin", memberName: "Robin" },
  parameters: {},
  parameterHash: "h1",
  required: 1,
  waitingFor: 1,
  rules: [],
  confirmations: [],
  youConfirmed: false,
  viewerCanDeploy: true,
  warnings: [],
  createdAt: iso(-1),
  expiresAt: iso(9),
  ...overrides,
});

const sam = { memberId: "m-sam", memberName: "Sam", at: iso(-1) };
const input = { typedEnvironment: "", scheduleAt: null };

describe("which actions wait on the person", () => {
  it("keeps pending ones they can confirm and scheduled ones waiting for a watcher", () => {
    const actions = [
      action({ id: "open" }),
      action({ id: "theirs", required: 2, confirmations: [sam] }),
      action({ id: "mine", required: 2, confirmations: [sam], youConfirmed: true }),
      action({ id: "watch", state: "watching" }),
      action({ id: "scheduled", state: "scheduled" }),
      action({ id: "done", state: "executed" }),
      action({ id: "gone", state: "expired" }),
      action({ id: "late", expiresAt: iso(-1) }),
      action({ id: "ownSolo", proposer: { memberId: ME, memberName: "Me" } }),
      action({
        id: "ownPair",
        required: 2,
        proposer: { memberId: ME, memberName: "Me", session: "s-1" },
      }),
    ];
    expect(
      needsYou(actions, NOW, VIEWER)
        .map((item) => item.id)
        .toSorted(),
    ).toEqual(["open", "ownSolo", "theirs", "watch"]);
  });

  it("counts nothing to confirm while the viewer is unknown", () => {
    expect(needsYou([action()], NOW, { id: null, deployer: true })).toHaveLength(0);
    expect(needsYou([action()], NOW, { id: ME, deployer: null })).toHaveLength(0);
  });

  it("asks only a known deployer to watch a scheduled action", () => {
    const watching = action({ state: "watching" });
    expect(needsYou([watching], NOW, { id: null, deployer: true })).toHaveLength(0);
    expect(needsYou([watching], NOW, { id: ME, deployer: null })).toHaveLength(0);
    expect(needsYou([watching], NOW, { id: ME, deployer: false })).toHaveLength(0);
    expect(needsYou([{ ...watching, viewerCanDeploy: false }], NOW, VIEWER)).toHaveLength(0);
    expect(needsYou([watching], NOW, VIEWER)).toHaveLength(1);
  });
});

describe("the countdown", () => {
  it("counts minutes and says when time is up", () => {
    expect(timeLeft(iso(23.5), NOW)).toBe("23 minutes left");
    expect(timeLeft(iso(1), NOW)).toBe("1 minute left");
    expect(timeLeft(iso(0.5), NOW)).toBe("under a minute left");
    expect(timeLeft(iso(180), NOW)).toBe("3 hours left");
  });

  it("treats a pending action past its expiry as expired before the backend says so", () => {
    expect(isExpired(action({ expiresAt: iso(-1) }), NOW)).toBe(true);
    expect(isExpired(action({ state: "scheduled", expiresAt: iso(-1) }), NOW)).toBe(false);
    expect(actionPill(action({ expiresAt: iso(-1) }), NOW).label).toBe("Expired");
  });
});

describe("the pill for each state", () => {
  it("tells a first confirmation from a second, and a stopped action from a failed one", () => {
    expect(actionPill(action(), NOW).label).toBe("Waiting for a confirmer");
    expect(actionPill(action({ confirmations: [sam] }), NOW).label).toBe(
      "Waiting for a second confirmer",
    );
    expect(actionPill(action({ state: "stopped" }), NOW).label).toBe("Didn't start");
    expect(actionPill(action({ state: "failed" }), NOW).tone).toBe("error");
    expect(actionPill(action({ state: "lapsed" }), NOW).label).toBe("Lapsed");
  });
});

describe("what stops a confirmation", () => {
  it("asks for production typed out, but not for staging or a dashboard change", () => {
    const production = action({ environment: "production" });
    expect(confirmBlocker(production, input, NOW)).toBe("Type production to confirm.");
    expect(
      confirmBlocker(production, { ...input, typedEnvironment: " production " }, NOW),
    ).toBeNull();
    expect(confirmBlocker(action({ environment: "staging" }), input, NOW)).toBeNull();
    expect(
      confirmBlocker(action({ environment: "production", kind: "dashboard" }), input, NOW),
    ).toBeNull();
  });

  it("refuses the member an agent proposed it for, only when two confirmers are needed", () => {
    const proposer = { memberId: ME, memberName: "Me" };
    const agent = { ...proposer, session: "s-1" };
    expect(viewerBlock(action({ proposer: agent }), VIEWER)).toBeNull();
    expect(viewerBlock(action({ proposer: agent, required: 2 }), VIEWER)).toMatch(
      /Your agent proposed this/,
    );
    expect(viewerBlock(action({ proposer, required: 2 }), VIEWER)).toBeNull();
  });

  it("fails closed while the viewer's id or access is unknown", () => {
    expect(viewerBlock(action(), { id: null, deployer: true })).toBe("Checking access.");
    expect(viewerBlock(action(), { id: ME, deployer: null })).toBe("Checking access.");
  });

  it("refuses a member without deploy, globally or on the action's network", () => {
    expect(viewerBlock(action(), { id: ME, deployer: false })).toBe(
      "You need deploy on this network.",
    );
    expect(viewerBlock(action({ viewerCanDeploy: false }), VIEWER)).toBe(
      "You need deploy on this network.",
    );
    expect(viewerBlock(action({ viewerCanDeploy: true }), VIEWER)).toBeNull();
  });

  it("refuses the person who already confirmed", () => {
    expect(viewerBlock(action({ youConfirmed: true }), VIEWER)).toMatch(
      /You confirmed this already/,
    );
  });

  it("refuses a schedule time in the past", () => {
    expect(confirmBlocker(action(), { ...input, scheduleAt: "2026-12-11T11:00" }, NOW)).toBe(
      "Pick a time in the future.",
    );
  });

  it("offers a later start only with a warning and before anyone confirmed", () => {
    const warned = action({ warnings: ["112 players online."] });
    expect(canSchedule(warned)).toBe(true);
    expect(canSchedule(action())).toBe(false);
    expect(canSchedule({ ...warned, confirmations: [sam] })).toBe(false);
  });
});

describe("the agent's reading", () => {
  it("joins the reasons and caps their length", () => {
    expect(readingText(["x".repeat(900)])).toHaveLength(603);
    expect(readingText(["  one", "two  "])).toBe("one\ntwo");
  });
});

describe("frozen parameters", () => {
  it("shows strings as they are and anything else as JSON", () => {
    expect(parameterRows({ release: "R-42", pulls: 6, scope: ["a", "b"] })).toEqual([
      ["release", "R-42"],
      ["pulls", "6"],
      ["scope", '["a","b"]'],
    ]);
  });

  it("names the release whose classification set the requirement", () => {
    expect(releaseOf(action({ parameters: { release: "2026.12.09-1" } }))).toBe("2026.12.09-1");
    expect(releaseOf(action({ parameters: { release: 3 } }))).toBeNull();
    expect(releaseOf(action())).toBeNull();
  });
});

describe("a partly finished rollout", () => {
  it("groups servers by the release they report", () => {
    const rollout = {
      servers: [
        { name: "s1", repo: "acme/a", release: "R-42", updated: true },
        { name: "s2", repo: "acme/a", release: "R-41", updated: false },
        { name: "s3", repo: "acme/a", release: "R-42", updated: true },
      ],
    } as Pick<RolloutView, "servers"> as RolloutView;
    expect(serversByRelease(rollout)).toEqual([
      { release: "R-42", servers: ["s1", "s3"] },
      { release: "R-41", servers: ["s2"] },
    ]);
  });
});

describe("adding a left-out PR to the changelog", () => {
  it("strips pings and links from the title, as the backend does for the draft", () => {
    expect(
      changelogSafe(
        "Fix shop @everyone <@123> <@&456> <#789> [see](https://example.com/a) https://example.com/b",
      ),
    ).toBe("Fix shop see");
    expect(addChangelogLine("**General Changes**:", "Hi @here")).toBe(
      "**General Changes**:\n> - Hi",
    );
  });

  it("adds the line at the end of General Changes", () => {
    const text = "# Changelog\n\n**General Changes**:\n> - One\n\n**General Fixes**:\n> - Two";
    expect(addChangelogLine(text, "Three")).toBe(
      "# Changelog\n\n**General Changes**:\n> - One\n> - Three\n\n**General Fixes**:\n> - Two",
    );
  });

  it("starts the section when the draft has none", () => {
    expect(addChangelogLine("# Changelog", "Three")).toBe(
      "# Changelog\n\n**General Changes**:\n> - Three",
    );
  });
});
