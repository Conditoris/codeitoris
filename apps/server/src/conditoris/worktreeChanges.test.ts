import { describe, expect, it } from "vite-plus/test";

import { parsePorcelain } from "./worktreeChanges.ts";

describe("parsePorcelain", () => {
  it("reads modified, added, untracked, deleted and renamed files", () => {
    const output = [
      " M src/Claims.kt",
      "A  src/New.kt",
      "?? notes.txt",
      " D old/Gone.kt",
      "R  src/Renamed.kt",
      "src/Before.kt",
      "MM build.gradle.kts",
      "",
    ].join("\0");
    expect(parsePorcelain(output)).toEqual([
      { path: "src/Claims.kt", kind: "M" },
      { path: "src/New.kt", kind: "A" },
      { path: "notes.txt", kind: "A" },
      { path: "old/Gone.kt", kind: "D" },
      { path: "src/Renamed.kt", kind: "A" },
      { path: "build.gradle.kts", kind: "M" },
    ]);
  });

  it("keeps spaces in paths", () => {
    expect(parsePorcelain(" M docs/read me.md\0")).toEqual([
      { path: "docs/read me.md", kind: "M" },
    ]);
  });
});
