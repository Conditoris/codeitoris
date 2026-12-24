import type { BranchChangesView, WorktreeView } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

vi.mock(import("~/components/files/useDirectoryEntries"), () => ({
  useDirectoryEntries: (() => ({
    entries: [],
    ready: true,
    error: null,
    load: async () => undefined,
  })) as never,
}));

import { WorktreeTree } from "./WorktreeTree";

function treeRow(path: string): HTMLElement | null {
  for (const host of document.querySelectorAll("*")) {
    const row = host.shadowRoot?.querySelector<HTMLElement>(`[data-item-path="${path}"]`);
    if (row) return row;
  }
  return null;
}

const MERGE_BASE = "c".repeat(40);

const repo = (sinceBase: BranchChangesView | null): WorktreeView => ({
  folder: "D:/work/core",
  repos: [
    {
      path: "",
      gitHubName: null,
      branch: "feat/mail",
      changes: [{ path: "notes.txt", kind: "A" }],
      changesOmitted: false,
      sinceBase,
    },
  ],
});

const tree = (worktree: WorktreeView | null, worktreeError: string | null = null) => (
  <div style={{ height: 400, width: 300, display: "flex" }}>
    <WorktreeTree
      environmentId={"env-1" as EnvironmentId}
      folder="D:/work/core"
      worktree={worktree}
      worktreeError={worktreeError}
      mode="changes"
      onMode={() => {}}
      live={null}
      selectedPath={null}
      onOpenFile={() => {}}
    />
  </div>
);

it("shows what subagents committed on the branch, with the untracked files", async () => {
  await using _screen = await render(
    tree(
      repo({
        baseRef: "origin/main",
        mergeBase: MERGE_BASE,
        changes: [{ path: "mail/Mailbox.kt", kind: "A" }],
        changesOmitted: false,
      }),
    ),
  );
  await vi.waitFor(() => expect(treeRow("mail/Mailbox.kt")).not.toBeNull());
  expect(treeRow("notes.txt")).not.toBeNull();
});

it("says nothing changed on a branch with no work since its base", async () => {
  const clean = repo({
    baseRef: "origin/main",
    mergeBase: MERGE_BASE,
    changes: [],
    changesOmitted: false,
  });
  await using _screen = await render(
    tree({ ...clean, repos: [{ ...clean.repos[0]!, changes: [] }] }),
  );
  await expect.element(page.getByText("Nothing changed on this branch yet.")).toBeVisible();
});

it("says why the changes could not be read instead of reading forever", async () => {
  await using _screen = await render(tree(null, "That folder is not in one of your projects."));
  await expect
    .element(page.getByText("That folder is not in one of your projects.", { exact: false }))
    .toBeVisible();
  expect(page.getByText("Reading changes…").query()).toBeNull();
});
