import { describe, expect, it } from "vite-plus/test";

import { type BackendCall, makeDeployClient } from "./deploy.ts";

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
  readonly query?: Record<string, string>;
}

/** A client whose every call answers `json` and records what it sent. */
function clientAnswering(json: unknown) {
  const sent: Array<Sent> = [];
  const call: BackendCall = async (method, path, decode, options) => {
    sent.push({ method, path, ...options });
    return decode(json);
  };
  return { client: makeDeployClient(call), sent };
}

// As the backend writes it: null fields left out, defaults written.
const ACTION = {
  id: "act/1",
  kind: "hot-patch",
  network: "north",
  environment: "production",
  state: "pending",
  summary: "Hot patch 2 PRs to production",
  proposer: { memberId: "m-1", memberName: "Robin", session: "s-9" },
  parameters: { kind: "hot-patch", pulls: [{ repo: "acme/shop", number: 12 }] },
  parameterHash: "c41f09e2",
  required: 2,
  waitingFor: 1,
  rules: [{ rule: "schema-path", confirmers: 2, detail: "A schema file changed", path: "a.sql" }],
  confirmations: [{ memberId: "m-2", memberName: "Sam", at: "2026-12-11T10:00:00Z" }],
  youConfirmed: false,
  asked: [],
  viewerCanDeploy: true,
  warnings: ["112 players are online, above the threshold of 80."],
  createdAt: "2026-12-11T09:55:00Z",
  expiresAt: "2026-12-11T10:30:00Z",
};

const STATE = {
  network: "north",
  live: [
    {
      environment: "production",
      slot: "gamemode:survival",
      release: "rel-1",
      name: "2026.12.02-1",
      since: "2026-12-02T10:00:00Z",
      images: [{ repo: "acme/survival", digest: "sha256:aa", proxy: false }],
    },
  ],
  notes: ["Staging runs 2026.12.09-1. Production runs 2026.12.02-1 on gamemode:survival."],
  rollouts: [
    {
      id: "ro-1",
      kind: "deploy",
      release: "rel-2",
      name: "2026.12.09-1",
      environment: "production",
      scope: "gamemode:survival",
      state: "failed",
      requestedBy: "Sam",
      createdAt: "2026-12-11T09:00:00Z",
      steps: [],
      servers: [
        { name: "survival-01", repo: "acme/survival", release: "2026.12.09-1", updated: true },
      ],
      next: "Servers are split.",
      previous: "2026.12.02-1",
      log: [],
    },
  ],
  rollbacks: [],
  scheduled: ["Deploy 2026.12.09-1 to production at 2026-12-12T04:00:00Z"],
  incidents: [
    {
      id: "inc-1",
      network: "north",
      title: "Crates gave double rewards",
      started: "2026-12-10T20:00:00Z",
      openedBy: "m-2",
      openedByName: "Sam",
      releases: ["rel-1"],
      servers: [],
      pulls: [],
    },
  ],
};

describe("the deploy client", () => {
  it("reads the open actions and one action, leaving absent fields absent", async () => {
    const list = clientAnswering([ACTION]);
    const [listed] = await list.client.actions();
    expect(listed?.state).toBe("pending");
    expect(list.sent).toEqual([{ method: "GET", path: "/actions" }]);

    const one = clientAnswering(ACTION);
    const action = await one.client.action("act/1");
    expect(action.proposer.memberName).toBe("Robin");
    expect(action.startAt).toBeUndefined();
    expect(action.rules[0]?.path).toBe("a.sql");
    expect(one.sent).toEqual([{ method: "GET", path: "/actions/act%2F1" }]);
  });

  it("sends the shown hash, the typed environment and the ask for a second", async () => {
    const { client, sent } = clientAnswering(ACTION);
    await client.confirm("act/1", {
      parameterHash: "c41f09e2",
      typedEnvironment: "production",
      askForSecond: true,
    });
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/actions/act%2F1/confirm",
        body: { parameterHash: "c41f09e2", typedEnvironment: "production", askForSecond: true },
      },
    ]);
  });

  it("schedules and watches through their own routes", async () => {
    const { client, sent } = clientAnswering({ ...ACTION, state: "watching" });
    await client.schedule("act-1", "2031-01-02T04:00:00.000Z");
    const watched = await client.watch("act-1");
    expect(watched.state).toBe("watching");
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/actions/act-1/schedule",
        body: { startAt: "2031-01-02T04:00:00.000Z" },
      },
      { method: "POST", path: "/actions/act-1/watch" },
    ]);
  });

  it("reads a network's release state by query", async () => {
    const { client, sent } = clientAnswering(STATE);
    const state = await client.releaseState("north");
    expect(sent).toEqual([{ method: "GET", path: "/releases", query: { network: "north" } }]);
    expect(state.live[0]?.previous).toBeUndefined();
    expect(state.rollouts[0]?.servers[0]?.updated).toBe(true);
    expect(state.incidents[0]?.ended).toBeUndefined();
  });

  it("reads a release's contents by network, and its changelog by release id", async () => {
    const changelog = {
      id: "rel-1",
      name: "2026.12.09-1",
      copyText: "edited",
      draft: "draft",
      edited: "edited",
      editedBy: "Sam",
      editedAt: "2026-12-11T10:00:00Z",
      changes: [],
      fixes: [],
      leftOut: [{ pull: "acme/core#90", title: "Bump Gradle", reason: "Build only" }],
      date: "2026-12-11",
      pulls: [],
      draftedAt: "2026-12-11T09:00:00Z",
    };
    const content = clientAnswering({ network: "north", name: "2026.12.09-1", tickets: [] });
    const read = await content.client.releaseContent("north", "rel-1");
    expect(read.id).toBeUndefined();
    expect(read.classification).toBeUndefined();
    expect(read.changelog).toBeUndefined();
    expect(content.sent[0]?.path).toBe("/releases/north/rel-1");

    const calls = clientAnswering(changelog);
    const loaded = await calls.client.changelog("rel/1");
    await calls.client.draftChangelog("rel/1");
    const saved = await calls.client.saveChangelog("rel/1", "edited");
    expect(loaded.name).toBe("2026.12.09-1");
    expect(saved.copyText).toBe("edited");
    expect(calls.sent).toEqual([
      { method: "GET", path: "/deploy/releases/rel%2F1/changelog" },
      { method: "POST", path: "/deploy/releases/rel%2F1/changelog/draft" },
      { method: "PUT", path: "/deploy/releases/rel%2F1/changelog", body: { text: "edited" } },
    ]);
  });

  it("refuses an action without the viewer's deploy standing", async () => {
    const { viewerCanDeploy: _, ...withoutStanding } = ACTION;
    const { client } = clientAnswering(withoutStanding);
    await expect(client.action("act/1")).rejects.toThrow();
  });

  it("reads the overview, with absent player counts and staleness left absent", async () => {
    const { client, sent } = clientAnswering([
      {
        network: "north",
        displayName: "North",
        playerThreshold: 80,
        peakHours: { zone: "Europe/London", from: "18:00", to: "22:00" },
        environments: [
          { environment: "staging", serversReporting: 3, serversSilent: 0 },
          {
            environment: "production",
            serversReporting: 4,
            serversSilent: 1,
            staleSince: "2026-12-11T09:00:00Z",
          },
        ],
      },
    ]);
    const [north] = await client.overview();
    expect(sent).toEqual([{ method: "GET", path: "/deploy/overview" }]);
    expect(north?.playersOnline).toBeUndefined();
    expect(north?.environments[0]?.staleSince).toBeUndefined();
    expect(north?.environments[1]?.staleSince).toBe("2026-12-11T09:00:00Z");
  });

  it("reads a network's releases by query", async () => {
    const { client, sent } = clientAnswering([
      {
        release: {
          id: "rel-1",
          network: "north",
          name: "2026.12.09-1",
          images: [],
          pulls: [],
          hotfix: false,
          registeredAt: "2026-12-09T10:00:00Z",
          stagingDigests: {},
          smoke: { state: "failed", rollout: "ro-1", since: "2026-12-09T11:00:00Z" },
          productionHeard: false,
          owed: [],
          log: [],
        },
        production: { confirmers: 2, rules: [], blocked: "The smoke run failed." },
      },
    ]);
    const [release] = await client.releases("north");
    expect(sent).toEqual([
      { method: "GET", path: "/deploy/releases", query: { network: "north" } },
    ]);
    expect(release?.release.smoke?.state).toBe("failed");
    expect(release?.production.blocked).toBe("The smoke run failed.");
  });

  it("reads a release's promotion and signal, and runs and accepts a classification, by id", async () => {
    const classification = {
      verdict: "small",
      confirmersRequired: 1,
      hardRules: [],
      agentReasons: [],
      pulls: [],
      classifiedAt: "2026-12-11T10:00:00Z",
    };
    const reclassify = clientAnswering(classification);
    await reclassify.client.reclassify("rel/1");
    await reclassify.client.acceptClassification("rel/1");
    expect(reclassify.sent).toEqual([
      { method: "POST", path: "/deploy/releases/rel%2F1/classify" },
      { method: "POST", path: "/deploy/releases/rel%2F1/classify/accept" },
    ]);

    const signal = clientAnswering({
      id: "rel-1",
      name: "2026.12.09-1",
      environment: "staging",
      since: "2026-12-11T09:00:00Z",
      verdict: "not-configured",
      newIssues: 0,
      regressions: 0,
      spikes: 0,
      inRelease: 0,
      reason: "North names no Sentry projects in the catalogue.",
      lines: [],
    });
    const read = await signal.client.signal("rel-1", "staging");
    expect(read.sentryUrl).toBeUndefined();
    expect(signal.sent).toEqual([
      {
        method: "GET",
        path: "/deploy/releases/rel-1/signal",
        query: { environment: "staging" },
      },
    ]);

    const promotion = clientAnswering({
      id: "rel-1",
      network: "north",
      state: "released",
      steps: [{ repo: "acme/shop", kind: "plugin", commit: "abc", ahead: 2, phase: "released" }],
      pulls: [{ repo: "acme/shop", number: 12, title: "Fix refunds" }],
      morePulls: 0,
      tickets: [],
      blockers: [],
    });
    const set = await promotion.client.promotion("rel-1");
    expect(set.actionId).toBeUndefined();
    expect(promotion.sent).toEqual([{ method: "GET", path: "/deploy/releases/rel-1/promotion" }]);
  });

  it("refuses an answer whose action state it does not know", async () => {
    const { client } = clientAnswering({ ...ACTION, state: "OPEN" });
    await expect(client.action("act-1")).rejects.toThrow();
  });
});
