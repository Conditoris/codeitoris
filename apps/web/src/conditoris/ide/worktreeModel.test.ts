import type { WorktreeView } from "@conditoris/client/worktree";
import { describe, expect, it } from "vite-plus/test";

import { changeCounts, changesByPath, repoOf, treePaths } from "./worktreeModel";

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
