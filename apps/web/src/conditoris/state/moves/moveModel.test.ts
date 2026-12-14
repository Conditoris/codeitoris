import type { MovePlan, MoveView } from "@conditoris/client/pipeline";
import { describe, expect, it } from "vite-plus/test";

import { sampleAction } from "../../deploy/deployStub";
import {
  canCancel,
  canStop,
  changelogLines,
  groupMoves,
  isAsPlanned,
  people,
  secondPersonLine,
  timeChoices,
  windowText,
} from "./moveModel";

const plan: MovePlan = {
  network: "north",
  bundles: ["acme/claims"],
  steps: [{ name: "Survival", state: "waiting" }],
  confirmers: { confirmers: 1, rules: [] },
  blockers: [],
  tips: [],
  times: [],
};

const action = sampleAction("act-1", {
  kind: "deploy",
  summary: "Deploy Claims to production",
  network: "north",
  environment: "production",
});

const move: MoveView = {
  id: "move-1",
  group: "group-1",
  to: "production",
  network: "north",
  bundles: ["acme/claims"],
  state: "approval",
  steps: [{ name: "Survival", state: "waiting" }],
  action,
  startedBy: "You",
  createdAt: "2026-12-14T10:00:00Z",
};

describe("starting a move", () => {
  it("approves in the same click only what the plan showed", () => {
    expect(isAsPlanned(move, action, plan)).toBe(true);
    expect(isAsPlanned(move, { ...action, warnings: ["New build."] }, plan)).toBe(false);
    expect(isAsPlanned(move, { ...action, required: 2 }, plan)).toBe(false);
    expect(isAsPlanned({ ...move, steps: [...move.steps, move.steps[0]!] }, action, plan)).toBe(
      false,
    );
    expect(isAsPlanned(move, action, undefined)).toBe(false);
  });

  it("keeps the moves of one request together, and apart from the next request", () => {
    const later = { ...move, id: "move-2", group: "group-2", createdAt: "2026-12-14T10:00:01Z" };
    const south = { ...move, id: "move-3", network: "south" };
    expect(groupMoves([move, later, south]).map((group) => group.ids)).toEqual([
      ["move-1", "move-3"],
      ["move-2"],
    ]);
  });

  it("offers cancel before a move starts and stop while it runs", () => {
    expect(canCancel(move)).toBe(true);
    expect(canCancel({ ...move, state: "scheduled" })).toBe(true);
    expect(canCancel({ ...move, state: "running" })).toBe(false);
    expect(canStop({ ...move, state: "running" })).toBe(true);
    expect(canStop({ ...move, state: "paused" })).toBe(true);
    expect(canStop(move)).toBe(false);
  });
});

describe("the move window", () => {
  it("tells a stopped move from one that never started", () => {
    const view = {
      builtAt: "2026-12-14T10:00:00Z",
      pullRequestsConnected: true,
      networks: [],
      stages: [],
      moves: [],
      problems: [],
    };
    const viewer = { id: "m-you", deployer: true };
    const now = Date.parse("2026-12-14T10:10:00Z");
    const stopped: MoveView = {
      ...move,
      state: "cancelled",
      steps: [
        { name: "Survival", state: "done" },
        { name: "Proxies", state: "waiting" },
      ],
      attention: "Stopped by Sam before Proxies.",
    };
    expect(windowText([stopped], "stopped", view, viewer, now)).toEqual({
      title: "claims stopped",
      intro: "Stopped by Sam before Proxies.",
    });
    expect(windowText([{ ...move, state: "cancelled" }], "stopped", view, viewer, now).title).toBe(
      "claims did not start",
    );
  });

  it("names who approved and who was asked", () => {
    const half = {
      ...action,
      required: 2,
      waitingFor: 1,
      confirmations: [{ memberId: "m-you", memberName: "You", at: "2026-12-14T10:00:00Z" }],
      asked: ["Sam", "Kim"],
    };
    expect(people(half, "North")).toEqual([
      { name: "You", approved: true },
      { name: "Sam or Kim", approved: false },
    ]);
    expect(people({ ...half, asked: [] }, "North")).toEqual([
      { name: "You", approved: true },
      { name: "Someone else who can deploy North", approved: false },
    ]);
  });

  it("says why two people approve, once per reason", () => {
    expect(secondPersonLine({ required: 1, rules: [] })).toBeNull();
    expect(
      secondPersonLine({
        required: 2,
        rules: [
          { confirmers: 2, detail: "Commons runs on every server" },
          { confirmers: 2, detail: "Commons runs on every server" },
        ],
      }),
    ).toBe("Two people have to approve this. Commons runs on every server.");
  });

  it("merges the same time on two networks and keeps each network's note", () => {
    const networks = [
      { slug: "north", displayName: "North", canDeploy: true },
      { slug: "south", displayName: "South", canDeploy: true },
    ];
    const now = { label: "Now", note: "", suggested: false };
    const choices = timeChoices(
      [
        { ...plan, times: [{ ...now, note: "53 players" }] },
        { ...plan, network: "south", times: [{ ...now, note: "4 players" }] },
      ],
      networks,
    );
    expect(choices).toEqual([
      {
        at: null,
        label: "Now",
        notes: ["North: 53 players", "South: 4 players"],
        suggested: false,
      },
    ]);
  });

  it("shows the changelog's text without its Discord marks", () => {
    expect(changelogLines("## New\n- **Claims** show borders\n\n-# small print")).toEqual([
      { text: "New", heading: true },
      { text: "- Claims show borders", heading: false },
      { text: "small print", heading: false },
    ]);
  });
});
