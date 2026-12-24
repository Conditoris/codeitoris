import type { WorktreeView } from "@conditoris/client/worktree";
import { describe, expect, it } from "vite-plus/test";

import {
  branchChangesByPath,
  changeCounts,
  changesByPath,
  diffBaseOf,
  repoOf,
  folderFolds,
  treePaths,
} from "./worktreeModel";

const view: WorktreeView = {
  folder: "D:/work",
  repos: [
    {
      path: "api",
      gitHubName: "acme/api",
      branch: "feat/x",
      changes: [
        { path: "api/src/a.ts", kind: "M" },
        { path: "api/src/b.ts", kind: "A" },
      ],
      changesOmitted: false,
    },
    {
      path: "web",
      gitHubName: "acme/web",
      branch: "main",
      changes: [{ path: "web/old.ts", kind: "D" }],
      changesOmitted: false,
    },
  ],
};

describe("worktree model", () => {
  it("rolls changes up to each folder, so a collapsed repository still shows them", () => {
    const counts = changeCounts(changesByPath(view));
    expect(counts.get("api/")).toBe(2);
    expect(counts.get("api/src/")).toBe(2);
    expect(counts.get("web/")).toBe(1);
  });

  it("keeps a deleted file in the tree", () => {
    const paths = treePaths([{ path: "web", kind: "directory" }], view.repos[1]!.changes, false);
    expect(paths).toEqual(["web/", "web/old.ts"]);
  });

  it("shows only changed files and their folders when filtered", () => {
    const listed = [
      { path: "api", kind: "directory" as const },
      { path: "README.md", kind: "file" as const },
    ];
    const paths = treePaths(listed, view.repos[0]!.changes, true);
    expect(paths).toEqual(["api/", "api/src/", "api/src/a.ts", "api/src/b.ts"]);
  });

  it("finds the repository a file is in", () => {
    expect(repoOf(view, "web/old.ts")?.gitHubName).toBe("acme/web");
    expect(repoOf(view, "notes.md")).toBeNull();
    expect(repoOf({ ...view, repos: [view.repos[0]!] }, null)?.branch).toBe("feat/x");
  });
});

describe("changes since the branch's base", () => {
  const MERGE_BASE = "a".repeat(40);
  const branched: WorktreeView = {
    folder: "D:/work",
    repos: [
      {
        ...view.repos[0]!,
        changes: [
          { path: "api/src/a.ts", kind: "M" },
          { path: "api/notes.txt", kind: "A" },
          { path: "api/src/reverted.ts", kind: "M" },
        ],
        sinceBase: {
          baseRef: "origin/main",
          mergeBase: MERGE_BASE,
          changes: [
            { path: "api/src/a.ts", kind: "M" },
            { path: "api/src/committed.ts", kind: "A" },
            { path: "api/src/gone.ts", kind: "D" },
          ],
          changesOmitted: false,
        },
      },
      { ...view.repos[1]!, sinceBase: null },
    ],
  };

  it("lists committed work with untracked files, and uncommitted changes where there is no base", () => {
    expect([...branchChangesByPath(branched)]).toEqual([
      ["api/src/a.ts", "M"],
      ["api/src/committed.ts", "A"],
      ["api/src/gone.ts", "D"],
      ["api/notes.txt", "A"],
      ["web/old.ts", "D"],
    ]);
  });

  it("falls back to uncommitted changes from a server that sends no base", () => {
    expect(branchChangesByPath(view)).toEqual(changesByPath(view));
  });

  it("diffs a file from its branch's base, else from HEAD", () => {
    expect(diffBaseOf(branched, "api/src/a.ts")).toBe(MERGE_BASE);
    expect(diffBaseOf(branched, "web/old.ts")).toBe("HEAD");
    expect(diffBaseOf(null, "api/src/a.ts")).toBe("HEAD");
  });
});

describe("folder folds", () => {
  it("counts a folder drawn in one row with its only folder as open when that one is", () => {
    const paths = ["a/", "a/b/", "a/b/one.kt", "a/b/two.kt", "c/", "c/d/", "c/x.kt"];
    const folds = folderFolds(paths, (folder) => folder === "a/b/" || folder === "c/d/");
    expect(Object.fromEntries(folds)).toEqual({
      "a/": true,
      "a/b/": true,
      "c/": false,
      "c/d/": true,
    });
  });
});
