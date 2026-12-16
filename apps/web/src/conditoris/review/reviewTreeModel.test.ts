import type { FileDiffMetadata } from "@pierre/diffs";
import { describe, expect, it } from "vite-plus/test";

import { getRenderablePatch } from "~/lib/diffRendering";

import type { FileEntry } from "./ReviewFiles";
import { unifiedPatchOf } from "./reviewModel";
import { canCommentOn, changesOf, oldContentsOf } from "./reviewTreeModel";
import type { DiffFileView } from "./githubSchemas";

function parsed(files: ReadonlyArray<DiffFileView>): ReadonlyArray<FileDiffMetadata> {
  const result = getRenderablePatch(unifiedPatchOf(files), `test-${Math.random()}`);
  return result?.kind === "files" ? result.files : [];
}

const lines = (count: number, text = (line: number) => `line ${line}`) =>
  Array.from({ length: count }, (_, index) => `${text(index + 1)}\n`).join("");

describe("oldContentsOf", () => {
  it("puts the old lines back in place of each hunk's new lines", () => {
    const head = lines(20, (line) =>
      line === 5 ? "five, edited" : line === 15 ? "added" : `line ${line > 15 ? line - 1 : line}`,
    );
    const [file] = parsed([
      {
        path: "src/Claims.kt",
        status: "modified",
        patch: [
          "@@ -4,3 +4,3 @@",
          " line 4",
          "-line 5",
          "+five, edited",
          " line 6",
          "@@ -13,4 +13,5 @@",
          " line 13",
          " line 14",
          "+added",
          " line 15",
          " line 16",
        ].join("\n"),
      },
    ]);
    expect(oldContentsOf(file!, head)).toBe(lines(19));
  });

  it("handles a hunk that only deletes, and one at the end of the file", () => {
    const head = "a\nb\nd\n";
    const [file] = parsed([
      {
        path: "notes.txt",
        status: "modified",
        patch: "@@ -2,3 +2,2 @@\n b\n-c\n d\n@@ -5 +3,0 @@\n-e",
      },
    ]);
    // The second hunk only deletes, so `+3,0` names the line `e` stood after.
    expect(oldContentsOf(file!, head)).toBe("a\nb\nc\nd\ne\n");
  });

  it("fails when the head file doesn't match the patch", () => {
    const [file] = parsed([
      { path: "a.txt", status: "modified", patch: "@@ -8,1 +8,1 @@\n-x\n+y" },
    ]);
    expect(() => oldContentsOf(file!, "short\n")).toThrow(/doesn't match/);
  });
});

describe("canCommentOn", () => {
  const [file] = parsed([
    {
      path: "src/Claims.kt",
      status: "modified",
      patch: "@@ -10,3 +10,4 @@\n a\n-b\n+c\n+d\n e\n@@ -30,2 +31,2 @@\n x\n-y\n+z",
    },
  ]);

  it("takes lines inside one hunk on either side", () => {
    expect(canCommentOn(file!, "RIGHT", 10, 13)).toBe(true);
    expect(canCommentOn(file!, "LEFT", 11, 11)).toBe(true);
    expect(canCommentOn(file!, "RIGHT", 32, 32)).toBe(true);
  });

  it("refuses lines outside the hunks or across two of them", () => {
    expect(canCommentOn(file!, "RIGHT", 1, 1)).toBe(false);
    expect(canCommentOn(file!, "RIGHT", 13, 14)).toBe(false);
    expect(canCommentOn(file!, "RIGHT", 12, 31)).toBe(false);
    expect(canCommentOn(file!, "LEFT", 13, 13)).toBe(false);
  });
});

describe("changesOf", () => {
  it("names each change the way the IDE tree does", () => {
    const files = parsed([
      { path: "src/Edited.kt", status: "modified", patch: "@@ -1 +1 @@\n-a\n+b" },
      { path: "src/New.kt", status: "added", patch: "@@ -0,0 +1 @@\n+fresh" },
      { path: "src/Gone.kt", status: "removed", patch: "@@ -1 +0,0 @@\n-old" },
      {
        path: "src/Moved.kt",
        previousPath: "src/Old.kt",
        status: "renamed",
        patch: "@@ -1 +1 @@\n-a\n+b",
      },
    ]);
    const entries: FileEntry[] = [
      ...files.map((file) => ({ path: file.name, file, withoutPatch: false, openThreads: 0 })),
      { path: "art/map.png", file: null, withoutPatch: true, openThreads: 0 },
      { path: "docs/Only.md", file: null, withoutPatch: false, openThreads: 2 },
    ];
    expect([...changesOf(entries)]).toEqual([
      ["src/Edited.kt", "M"],
      ["src/New.kt", "A"],
      ["src/Gone.kt", "D"],
      ["src/Moved.kt", "A"],
      ["art/map.png", "M"],
    ]);
  });
});
