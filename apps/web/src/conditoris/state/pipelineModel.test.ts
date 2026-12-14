import { describe, expect, it } from "vite-plus/test";

import { createStubPipelineApi } from "./pipelineStub";
import {
  adviceLine,
  networkCell,
  nextSort,
  NOTHING_PICKED,
  sortChanges,
  togglePick,
} from "./pipelineModel";

const view = () => createStubPipelineApi().pipeline();

describe("the State page's tables", () => {
  it("sorts by a column and keeps ties newest first either way", async () => {
    const { stages, networks } = await view();
    const ready = stages[0]!.changes;
    const byAuthor = sortChanges(ready, { column: "author", descending: false }, networks);
    expect(byAuthor.map((change) => change.author)).toEqual(
      ready.map((change) => change.author).toSorted(),
    );
    const robin = byAuthor.filter((change) => change.author === "Robin");
    const robinDown = sortChanges(ready, { column: "author", descending: true }, networks).filter(
      (change) => change.author === "Robin",
    );
    expect(robinDown).toEqual(robin);
    expect(robin.map((change) => Date.parse(change.mergedAt))).toEqual(
      robin.map((change) => Date.parse(change.mergedAt)).toSorted((a, b) => b - a),
    );
  });

  it("turns a column round on the second click and starts a new one ascending", () => {
    const first = nextSort({ column: "kind", descending: false }, "title");
    expect(first).toEqual({ column: "title", descending: false });
    expect(nextSort(first, "title")).toEqual({ column: "title", descending: true });
  });

  it("names every network together as Both", async () => {
    const { networks } = await view();
    expect(networkCell(networks, ["north", "south"])).toBe("Both");
    expect(networkCell(networks, ["south"])).toBe("South");
  });
});

describe("the deploy agent's advice", () => {
  it("says what the picked changes need", async () => {
    const pipeline = await view();
    expect(adviceLine(pipeline, NOTHING_PICKED)).toBe(
      "Pick a change and I will show where it goes and what has to happen first.",
    );
    const relay = togglePick(NOTHING_PICKED, "ready", "acme/relay");
    expect(adviceLine(pipeline, relay)).toBe("Relay needs the new Commons, so send Commons too.");
    const both = togglePick(relay, "ready", "acme/commons");
    expect(adviceLine(pipeline, both)).toBe(
      "Commons ships as one build, so its 6 changes go together.",
    );
    expect(adviceLine(pipeline, togglePick(NOTHING_PICKED, "staging", "acme/claims"))).toBe(
      "Claims is on staging and can go to production.",
    );
  });
});
