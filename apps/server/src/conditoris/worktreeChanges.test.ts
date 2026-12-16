// @effect-diagnostics nodeBuiltinImport:off - the posix path module stands in for the Path service.
import * as NodePath from "node:path";

import type { ReviewDiffPreviewSource } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type * as Path from "effect/Path";
import { it as effectIt } from "@effect/vitest";
import { describe, expect, it } from "vite-plus/test";

import {
  branchChanges,
  cachedBranchRange,
  isInsideAny,
  parsePorcelain,
} from "./worktreeChanges.ts";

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

const MERGE_BASE = "b".repeat(40);

const branchRange = (
  files: ReviewDiffPreviewSource["files"],
  mergeBase = MERGE_BASE,
): ReviewDiffPreviewSource => ({
  id: "branch-range",
  kind: "branch-range",
  title: "Changes vs origin/main",
  baseRef: "origin/main",
  headRef: "feat/mail",
  mergeBase,
  diff: "",
  diffHash: "hash",
  truncated: false,
  ...(files === undefined ? {} : { files }),
});

const stat = (path: string, changeType?: "change" | "new" | "deleted" | "rename-changed") => ({
  path,
  previousPath: null,
  ...(changeType === undefined ? {} : { changeType }),
  additions: 1,
  deletions: 0,
});

describe("branchChanges", () => {
  it("lists what the branch changed since its base, with renames as new files", () => {
    const source = branchRange([
      stat("mail/Mailbox.kt", "change"),
      stat("mail/Parcel.kt", "new"),
      stat("core/Old.kt", "deleted"),
      stat("mail/Moved.kt", "rename-changed"),
      stat("build.gradle.kts"),
    ]);
    expect(branchChanges(source)).toEqual({
      baseRef: "origin/main",
      mergeBase: MERGE_BASE,
      changes: [
        { path: "mail/Mailbox.kt", kind: "M" },
        { path: "mail/Parcel.kt", kind: "A" },
        { path: "core/Old.kt", kind: "D" },
        { path: "mail/Moved.kt", kind: "A" },
        { path: "build.gradle.kts", kind: "M" },
      ],
      changesOmitted: false,
    });
  });

  it("keeps only a folder's own part of the repository, up to the limit", () => {
    const source = branchRange([stat("mail/a.kt"), stat("core/b.kt"), stat("mail/c.kt")]);
    expect(branchChanges(source, 1, "mail/")).toMatchObject({
      changes: [{ path: "a.kt", kind: "M" }],
      changesOmitted: true,
    });
  });

  it("has nothing for a branch without a base, or no branch range at all", () => {
    expect(branchChanges(branchRange([stat("a.kt")], "HEAD"))).toBeNull();
    expect(branchChanges(null)).toBeNull();
  });

  it("says the list is partial when the review could not list every file", () => {
    expect(branchChanges(branchRange(undefined))).toMatchObject({
      changes: [],
      changesOmitted: true,
    });
  });
});

describe("cachedBranchRange", () => {
  effectIt.effect("reads a repository again only once its key changes", () =>
    Effect.gen(function* () {
      const reads: string[] = [];
      const read = cachedBranchRange((root) =>
        Effect.sync(() => {
          reads.push(root);
          return branchRange([stat(`${root}.kt`)]);
        }),
      );
      yield* read("api", "head-1");
      yield* read("api", "head-1");
      yield* read("web", "head-1");
      const moved = yield* read("api", "head-2");
      expect(reads).toEqual(["api", "web", "api"]);
      expect(moved?.files?.[0]?.path).toBe("api.kt");
    }),
  );
});
