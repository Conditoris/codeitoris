// @effect-diagnostics nodeBuiltinImport:off - the posix path module stands in for the Path service.
import * as NodePath from "node:path";

import type * as Path from "effect/Path";
import { describe, expect, it } from "vite-plus/test";

import { isInsideAny, parsePorcelain } from "./worktreeChanges.ts";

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
    expect(parsePorcelain(output).changes).toEqual([
      { path: "src/Claims.kt", kind: "M" },
      { path: "src/New.kt", kind: "A" },
      { path: "notes.txt", kind: "A" },
      { path: "old/Gone.kt", kind: "D" },
      { path: "src/Renamed.kt", kind: "A" },
      { path: "build.gradle.kts", kind: "M" },
    ]);
  });

  it("keeps spaces in paths", () => {
    expect(parsePorcelain(" M docs/read me.md\0").changes).toEqual([
      { path: "docs/read me.md", kind: "M" },
    ]);
  });
});

describe("isInsideAny", () => {
  const path = NodePath.posix as unknown as Path.Path;

  it("allows a project folder and anything inside it", () => {
    expect(isInsideAny("/work/api", ["/work/api"], path)).toBe(true);
    expect(isInsideAny("/work/api/src", ["/work/api"], path)).toBe(true);
  });

  it("refuses folders outside every project, including a sibling with the same prefix", () => {
    expect(isInsideAny("/work/api-old", ["/work/api"], path)).toBe(false);
    expect(isInsideAny("/work/api/../secrets", ["/work/api"], path)).toBe(false);
    expect(isInsideAny("/etc", ["/work/api"], path)).toBe(false);
    expect(isInsideAny("/work/api", [], path)).toBe(false);
  });
});

describe("parsePorcelain limits", () => {
  it("stops at the limit and says more were left out", () => {
    const output = ["?? a.ts", "?? b.ts", "?? c.ts", ""].join("\0");
    expect(parsePorcelain(output, 2)).toEqual({
      changes: [
        { path: "a.ts", kind: "A" },
        { path: "b.ts", kind: "A" },
      ],
      omitted: true,
    });
  });

  it("keeps only changes inside a folder of the repository", () => {
    const output = [" M api/a.ts", " M web/b.ts", ""].join("\0");
    expect(parsePorcelain(output, 10, "api/").changes).toEqual([{ path: "a.ts", kind: "M" }]);
  });
});
