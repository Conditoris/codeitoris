import type { LiveGroupView, ServerView, StateView } from "@conditoris/client/state";
import { describe, expect, it } from "vite-plus/test";

import {
  headline,
  lastChange,
  learningOf,
  stagingDifferences,
  versionsOf,
  whenLabel,
} from "./statePresentation";

const server = (name: string, commit: string, silent = false): ServerView => ({
  name,
  environment: "production",
  group: "survival",
  image: "survival",
  tag: "latest",
  digest: "sha256:abc",
  commit,
  commitMessage: "Shop refunds",
  status: "running",
  players: 3,
  heardAt: "2026-12-09T10:00:00Z",
  silent,
});

const group = (overrides: Partial<LiveGroupView> = {}): LiveGroupView => ({
  name: "survival",
  environment: "production",
  commit: "a91c4e2ff",
  commitMessage: "Shop refunds",
  since: "2026-12-09T09:58:00Z",
  reporting: 2,
  known: 2,
  mixed: false,
  servers: [server("survival-01", "a91c4e2ff"), server("survival-02", "a91c4e2ff")],
  ...overrides,
});

const view = (overrides: Partial<StateView> = {}): StateView => ({
  project: "north",
  displayName: "North",
  builtAt: "2026-12-09T10:00:00Z",
  listening: true,
  gamemodesRunning: 1,
  gamemodes: 1,
  serversReporting: 2,
  servers: 2,
  production: [group()],
  staging: [],
  problems: [],
  recent: [],
  pullRequestsConnected: false,
  merged: [],
  waitingInDev: [],
  ticketsConnected: false,
  upcoming: [],
  brief: { text: "", tokens: 0, budget: 400, builtAt: "2026-12-09T10:00:00Z" },
  ...overrides,
});

describe("headline", () => {
  it("says live versions are unknown before heartbeats are read", () => {
    expect(headline(view({ listening: false }))).toBe("Codeitoris is not reading heartbeats yet");
  });

  it("counts problems", () => {
    expect(headline(view())).toBe("Production is up");
    expect(headline(view({ problems: ["proxy-02 silent"] }))).toBe(
      "Production is up, with one problem",
    );
    expect(headline(view({ problems: ["a", "b"] }))).toBe("Production is up, with 2 problems");
  });

  it("calls out quiet production", () => {
    expect(headline(view({ serversReporting: 0 }))).toBe("Every production server has gone quiet");
    expect(headline(view({ servers: 0, serversReporting: 0 }))).toBe(
      "No production server has reported yet",
    );
  });
});

describe("live groups", () => {
  it("counts the versions of a mixed group, ignoring silent servers", () => {
    const mixed = group({
      commit: null,
      mixed: true,
      servers: [
        server("s1", "1111111aa"),
        server("s2", "2222222bb"),
        server("s3", "2222222bb"),
        server("s4", "3333333cc", true),
      ],
    });
    expect(versionsOf(mixed)).toEqual(["2222222 on 2", "1111111 on 1"]);
  });

  it("keeps only staging groups that differ from production", () => {
    const same = group({ environment: "staging" });
    const ahead = group({ name: "lobby", environment: "staging" });
    const newer = group({ environment: "staging", commit: "b000000" });
    expect(stagingDifferences(view({ staging: [same] }))).toEqual([]);
    expect(stagingDifferences(view({ staging: [ahead, newer] }))).toEqual([ahead, newer]);
  });

  it("finds the latest version change", () => {
    const lobby = group({ name: "lobby", since: "2026-12-09T11:00:00Z" });
    expect(lastChange(view({ production: [group(), lobby, group({ since: null })] }))).toBe(lobby);
    expect(lastChange(view({ production: [] }))).toBeNull();
  });
});

it("links learning changes to their learning", () => {
  const event = {
    id: "e1",
    network: "north",
    kind: "learning.vetoed",
    at: "2026-12-09T10:00:00Z",
    text: "learning vetoed",
    repos: [],
    servers: [],
    ref: "l1",
  };
  expect(learningOf(event)).toBe("l1");
  expect(learningOf({ ...event, kind: "version.live", ref: "sha256:abc" })).toBeNull();
});

it("labels times by day", () => {
  const now = new Date(2026, 11, 9, 12, 0).getTime();
  expect(whenLabel(new Date(2026, 11, 9, 9, 58).toISOString(), now)).toMatch(/^Today /);
  expect(whenLabel(new Date(2026, 11, 8, 21, 10).toISOString(), now)).toMatch(/^Yesterday /);
  expect(whenLabel(new Date(2026, 11, 3, 21, 10).toISOString(), now)).not.toMatch(
    /Today|Yesterday/,
  );
  expect(whenLabel(new Date(2026, 11, 10, 5, 0).toISOString(), now)).toMatch(/^Tomorrow /);
  expect(whenLabel(new Date(2026, 11, 14, 5, 0).toISOString(), now)).toMatch(/14.*, /);
});
