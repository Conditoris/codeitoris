import type { DeployOverview, PendingAction, RolloutState } from "@conditoris/client/deploy";
import { describe, expect, it } from "vite-plus/test";

import {
  addChangelogLine,
  changelogSafe,
  confirmBlocker,
  failedCheckLine,
  isExpired,
  needsYou,
  parameterRows,
  readingText,
  safeNextStep,
  sentryLine,
  serversByRelease,
  signalFor,
  stagingVsProduction,
  timeLeft,
} from "./deployModel";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const iso = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

const action = (overrides: Partial<PendingAction> = {}): PendingAction => ({
  id: "a1",
  kind: "DEPLOY",
  parameters: {},
  parameterHash: "h1",
  network: "north",
  environment: "development",
  proposer: "Robin's agent",
  required: 1,
  rules: [],
  confirmations: [],
  state: "OPEN",
  title: "Send R to staging",
  createdAt: iso(-1),
  expiresAt: iso(9),
  viewerIsProposer: false,
  viewerCanDeploy: true,
  ...overrides,
});

const input = {
  typedEnvironment: "",
  smokeOverrideReason: "",
  rollbackReason: "",
  scheduleAt: null,
};

describe("which actions wait on the person", () => {
  it("keeps open and failed-to-start actions, and a second confirmation someone else gave", () => {
    const actions = [
      action({ id: "open" }),
      action({
        id: "mine",
        state: "WAITING_SECOND",
        confirmations: [{ member: "Me", at: iso(-1), mine: true }],
      }),
      action({
        id: "theirs",
        state: "WAITING_SECOND",
        confirmations: [{ member: "Sam", at: iso(-1), mine: false }],
      }),
      action({ id: "late", state: "DID_NOT_START" }),
      action({ id: "done", state: "EXECUTED" }),
      action({ id: "gone", state: "EXPIRED" }),
      action({ id: "lapsed", expiresAt: iso(-1) }),
      action({ id: "own", viewerIsProposer: true }),
      action({ id: "noDeploy", viewerCanDeploy: false }),
    ];
    expect(
      needsYou(actions, NOW)
        .map((item) => item.id)
        .toSorted(),
    ).toEqual(["late", "open", "theirs"]);
  });
});

describe("the countdown", () => {
  it("counts minutes and says when time is up", () => {
    expect(timeLeft(iso(23.5), NOW)).toBe("23 minutes left");
    expect(timeLeft(iso(1), NOW)).toBe("1 minute left");
    expect(timeLeft(iso(0.5), NOW)).toBe("under a minute left");
    expect(timeLeft(iso(180), NOW)).toBe("3 hours left");
  });

  it("treats an open action past its expiry as expired before the backend says so", () => {
    expect(isExpired(action({ expiresAt: iso(-1) }), NOW)).toBe(true);
    expect(isExpired(action(), NOW)).toBe(false);
    expect(isExpired(action({ state: "SCHEDULED", expiresAt: iso(-1) }), NOW)).toBe(false);
  });
});

describe("what stops a confirmation", () => {
  it("asks for staging typed out for a staging action, but not for development", () => {
    const staging = action({ environment: "staging" });
    expect(confirmBlocker(staging, input, NOW)).toBe("Type staging to confirm.");
    expect(
      confirmBlocker(staging, { ...input, typedEnvironment: "production" }, NOW),
    ).not.toBeNull();
    expect(confirmBlocker(staging, { ...input, typedEnvironment: "staging" }, NOW)).toBeNull();
    expect(confirmBlocker(action({ environment: "development" }), input, NOW)).toBeNull();
  });

  it("refuses the proposer and a member without deploy, whatever they type", () => {
    const typed = { ...input, typedEnvironment: "staging" };
    expect(confirmBlocker(action({ viewerIsProposer: true }), typed, NOW)).toBe(
      "You proposed this, so someone else has to confirm it.",
    );
    expect(confirmBlocker(action({ viewerCanDeploy: false }), typed, NOW)).toBe(
      "You need deploy on this network to confirm it.",
    );
  });

  it("asks for production typed out for a production action", () => {
    const prod = action({ environment: "production" });
    expect(confirmBlocker(prod, input, NOW)).toBe("Type production to confirm.");
    expect(confirmBlocker(prod, { ...input, typedEnvironment: "Production" }, NOW)).not.toBeNull();
    expect(confirmBlocker(prod, { ...input, typedEnvironment: "production" }, NOW)).toBeNull();
  });

  it("needs a written reason to override a failed smoke run", () => {
    const smoke = action({ smokeFailed: true });
    expect(confirmBlocker(smoke, { ...input, smokeOverrideReason: "   " }, NOW)).toMatch(/smoke/);
    expect(confirmBlocker(smoke, { ...input, smokeOverrideReason: "Flaky test" }, NOW)).toBeNull();
  });

  it("needs a reason for a rollback", () => {
    const rollback = action({ kind: "ROLLBACK" });
    expect(confirmBlocker(rollback, input, NOW)).toMatch(/rolling back/);
    expect(confirmBlocker(rollback, { ...input, rollbackReason: "Crates broke" }, NOW)).toBeNull();
  });

  it("refuses a schedule time in the past", () => {
    expect(confirmBlocker(action(), { ...input, scheduleAt: "2026-12-11T00:00" }, NOW)).toBe(
      "Pick a time in the future.",
    );
    expect(confirmBlocker(action(), { ...input, scheduleAt: "2026-12-12T03:00" }, NOW)).toBeNull();
  });

  it("refuses the person who already confirmed", () => {
    const mine = action({
      state: "WAITING_SECOND",
      required: 2,
      confirmations: [{ member: "Me", at: iso(-1), mine: true }],
    });
    expect(confirmBlocker(mine, input, NOW)).toMatch(/second person/);
  });
});

describe("the agent's reading", () => {
  it("caps its length", () => {
    expect(readingText("x".repeat(900))).toHaveLength(603);
    expect(readingText("  short  ")).toBe("short");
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
});

const rollout = (overrides: Partial<RolloutState> = {}): RolloutState => ({
  jobId: "j1",
  release: "R-42",
  previousRelease: "R-41",
  environment: "production",
  state: "paused",
  servers: [
    { name: "s1", proxy: false, release: "R-42", step: "done" },
    { name: "s2", proxy: false, release: null, step: "failed" },
    { name: "s3", proxy: false, release: "R-41", step: "waiting" },
    { name: "p1", proxy: true, release: "R-41", step: "waiting" },
  ],
  ...overrides,
});

describe("a partly finished deploy", () => {
  it("groups servers by the release they report", () => {
    expect(serversByRelease(rollout())).toEqual([
      { release: "R-42", servers: ["s1"] },
      { release: "Not reporting", servers: ["s2"] },
      { release: "R-41", servers: ["s3", "p1"] },
    ]);
  });

  it("names the failed server and the way back", () => {
    expect(safeNextStep(rollout())).toBe(
      "Leave the job paused and look at s2 first. Resume once it reports R-42, or roll the 1 moved server back to R-41.",
    );
  });

  it("says players are unaffected when nothing moved", () => {
    const none = rollout({
      servers: [{ name: "s1", proxy: false, release: null, step: "failed" }],
    });
    expect(safeNextStep(none)).toMatch(/No server runs R-42 yet/);
  });

  it("has nothing to add while the job runs", () => {
    expect(safeNextStep(rollout({ state: "running" }))).toBeNull();
  });
});

describe("a scheduled deploy that didn't start", () => {
  it("names the check", () => {
    expect(failedCheckLine({ check: "no_watcher", detail: "Nobody was online." })).toBe(
      "It didn't start because nobody with deploy confirmed they were watching within 2 hours. Nobody was online.",
    );
  });
});

describe("staging against production", () => {
  const overview = (staging: string, smoke: "passed" | "failed"): DeployOverview => ({
    network: "north",
    displayName: "North",
    checkedAt: iso(0),
    playersOnline: 0,
    playerThreshold: 80,
    inPeakHours: false,
    environments: [
      { environment: "production", release: "R-41", serversReporting: 1, servers: 1 },
      { environment: "staging", release: staging, serversReporting: 1, servers: 1 },
    ],
    releases: [
      {
        id: "r42",
        name: "R-42",
        network: "north",
        lane: "release",
        digests: [],
        pulls: [],
        required: 1,
        smoke,
        createdAt: iso(-10),
      },
    ],
    scheduled: [],
    rollbacks: [],
    rollouts: [],
    incidents: [],
    sentry: [],
  });

  it("says when staging is ahead and how its smoke run went", () => {
    expect(stagingVsProduction(overview("R-42", "failed"))).toBe(
      "Staging is ahead of production with R-42. Smoke run: failed.",
    );
    expect(stagingVsProduction(overview("R-41", "passed"))).toBe(
      "Staging runs the same release as production.",
    );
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

describe("the Sentry signal", () => {
  const signal = {
    release: "R-42",
    environment: "production" as const,
    newIssues: 0,
    regressions: 0,
    spike: false,
    topIssues: [],
  };

  it("says nothing when Sentry saw nothing new", () => {
    expect(sentryLine(signal)).toBeNull();
  });

  it("leads with a spike and counts the rest", () => {
    expect(sentryLine({ ...signal, spike: true, newIssues: 3, regressions: 1 })).toBe(
      "Error spike, 3 new issues, 1 regression",
    );
  });

  it("finds the signal for a release on an environment", () => {
    expect(signalFor([signal], "R-42", "production")).toBe(signal);
    expect(signalFor([signal], "R-42", "staging")).toBeUndefined();
  });
});
