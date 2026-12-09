import type { Correction, DraftFile } from "@conditoris/client/corrections";
import { describe, expect, it } from "vite-plus/test";

import {
  gitHubReview,
  isWritten,
  placeByHand,
  putCorrection,
  removeCorrection,
} from "./draftModel";

const correction = (id: string, startLine: number, endLine = startLine): Correction => ({
  id,
  kind: "replace",
  startLine,
  endLine,
  note: `note ${id}`,
  mockup: null,
});

const file = (path: string, corrections: ReadonlyArray<Correction>): DraftFile => ({
  repo: "example/plugin",
  path,
  commit: "abc",
  contentHash: "hash-1",
  clean: true,
  corrections,
});

const anchor = (path: string, contentHash: string) => ({
  repo: "example/plugin",
  path,
  commit: "abc",
  contentHash,
  clean: true,
});

describe("putCorrection", () => {
  it("moves earlier corrections onto the file's new content before adding one", () => {
    const files = [file("src/Arena.kt", [correction("a", 10, 12), correction("b", 40)])];
    const next = putCorrection(
      files,
      anchor("src/Arena.kt", "hash-2"),
      [
        { id: "a", status: "moved", startLine: 14, endLine: 16, original: null },
        { id: "b", status: "placed", startLine: 40, endLine: 40, original: null },
      ],
      correction("c", 2),
    );
    if (typeof next === "string") throw new Error(next);
    expect(next[0]?.contentHash).toBe("hash-2");
    expect(next[0]?.corrections.map((entry) => [entry.id, entry.startLine])).toEqual([
      ["c", 2],
      ["a", 14],
      ["b", 40],
    ]);
  });

  it("refuses to move a file's corrections while one is unplaced or placements load", () => {
    const files = [file("src/Arena.kt", [correction("a", 10, 12)])];
    const unplaced = [
      { id: "a", status: "unplaced" as const, startLine: 10, endLine: 12, original: null },
    ];
    expect(
      putCorrection(files, anchor("src/Arena.kt", "hash-2"), unplaced, correction("c", 2)),
    ).toBe("unplaced");
    expect(putCorrection(files, anchor("src/Arena.kt", "hash-2"), null, correction("c", 2))).toBe(
      "placing",
    );
    expect(
      placeByHand(files, anchor("src/Arena.kt", "hash-2"), unplaced, "a", {
        startLine: 3,
        endLine: 4,
      }),
    ).toEqual([
      { ...files[0], contentHash: "hash-2", corrections: [{ ...correction("a", 3, 4) }] },
    ]);
  });

  it("starts a new file entry for a file without corrections", () => {
    const next = putCorrection([], anchor("src/Kit.kt", "hash-1"), [], correction("a", 3));
    expect(next).toEqual([
      { ...anchor("src/Kit.kt", "hash-1"), corrections: [correction("a", 3)] },
    ]);
  });
});

describe("removeCorrection", () => {
  it("drops a file once its last correction goes", () => {
    const files = [
      file("src/Arena.kt", [correction("a", 1)]),
      file("src/Kit.kt", [correction("b", 1)]),
    ];
    expect(removeCorrection(files, "src/Arena.kt", "a").map((entry) => entry.path)).toEqual([
      "src/Kit.kt",
    ]);
  });
});

describe("isWritten", () => {
  it("needs a note, or replacement code", () => {
    expect(isWritten({ kind: "delete", note: "  ", mockup: null })).toBe(false);
    expect(isWritten({ kind: "replace", note: "", mockup: "val x = 1" })).toBe(true);
  });
});

describe("gitHubReview", () => {
  it("comments inline on the pull request's head and puts the rest in the body", () => {
    const files = [
      file("src/Arena.kt", [{ ...correction("a", 4, 6), mockup: "fun reset() = Unit" }]),
      { ...file("src/Kit.kt", [correction("b", 9)]), clean: false },
    ];
    const plan = gitHubReview(files, "abc", (entry) => entry.path);
    expect(plan.submission.comments).toEqual([
      {
        path: "src/Arena.kt",
        line: 6,
        startLine: 4,
        side: "RIGHT",
        body: "note a",
        suggestion: "fun reset() = Unit",
      },
    ]);
    expect(plan.inBody).toEqual([
      { path: "src/Kit.kt", reason: "it was written on uncommitted changes" },
    ]);
    expect(plan.submission.body).toBe("**src/Kit.kt**, line 9: Change.\n\n```text\nnote b\n```");
  });
});
