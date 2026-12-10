import type { LocalInstance } from "@conditoris/client/testpilot";
import { describe, expect, it } from "vite-plus/test";

import { liveTargets, presentTarget, stateSummary } from "./liveState";

const instance = (change: Partial<LocalInstance> = {}): LocalInstance => ({
  id: "tp-1",
  account: "SampleAlex",
  phase: "running",
  connection: "playing",
  address: "dev.example.test",
  error: null,
  ...change,
});

describe("liveTargets", () => {
  it("puts clients here first and leaves out the backend's copy of them", () => {
    const targets = liveTargets([instance()], {
      clients: [
        { state: "waiting_for_account", member: "Robin", purpose: "relist", account: "SampleSam" },
        { state: "in_game", member: "Robin", purpose: "claims", account: "SampleSam", uuid: "u-2" },
        { state: "in_game", member: "Me", purpose: "border", account: "samplealex", uuid: "u-1" },
      ],
    });
    expect(targets.map((target) => target.key)).toEqual(["local:tp-1", "remote:u-2", "remote:0"]);
  });
});

describe("presentTarget", () => {
  const local = (change: Partial<LocalInstance>) =>
    presentTarget({ kind: "local", key: "k", instance: instance(change) });

  it("names each state a client here can be in", () => {
    expect(local({ phase: "starting" })).toMatchObject({ label: "Starting", video: false });
    expect(local({})).toMatchObject({ label: "Connected", video: true });
    expect(local({ connection: "connecting" })).toMatchObject({ label: "Joining", video: true });
    expect(local({ connection: "menu" })).toMatchObject({ label: "Disconnected", video: true });
    expect(local({ phase: "crashed", error: "The game closed." })).toMatchObject({
      label: "Crashed",
      detail: "The game closed.",
      tone: "error",
    });
  });

  it("says who waits for an account and where in the queue", () => {
    const waiting = presentTarget({
      kind: "remote",
      key: "k",
      activity: {
        state: "waiting_for_account",
        member: "Robin",
        purpose: "relist",
        account: "SampleSam",
        position: 2,
      },
    });
    expect(waiting).toMatchObject({ label: "Waiting for the account", video: false });
    expect(waiting.detail).toBe("Robin's session waits for SampleSam. Number 2 in the queue.");
  });
});

describe("stateSummary", () => {
  it("reads position, screen and the last chat lines", () => {
    expect(
      stateSummary({
        player: { position: { x: -48.5, y: 71, z: 112.25 } },
        screen: { class: "InventoryScreen", title: "Chest" },
        chat: [{ text: "one" }, { text: "two" }, "three", { text: "four" }],
      }),
    ).toEqual([
      { label: "Position", value: "-48.5, 71.0, 112.3" },
      { label: "Screen", value: "Chest" },
      { label: "Chat", value: "two\nthree\nfour" },
    ]);
    expect(stateSummary(null)).toEqual([]);
  });
});
