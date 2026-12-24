import type { BranchChangesView, WorktreeView } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "../../index.css";
import { render } from "../../../test/render";

const listed = vi.hoisted(() => ({
  entries: [] as ReadonlyArray<{ path: string; kind: "file" | "directory" }>,
}));
vi.mock(import("~/components/files/useDirectoryEntries"), () => ({
  useDirectoryEntries: (() => ({
    entries: listed.entries,
    ready: true,
    error: null,
    load: async () => undefined,
  })) as never,
}));

import type { TreeMode } from "./ideLayout";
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

const tree = (
  worktree: WorktreeView | null,
  worktreeError: string | null = null,
  mode: TreeMode = "changes",
) => (
  <div style={{ height: 400, width: 300, display: "flex" }}>
    <WorktreeTree
      environmentId={"env-1" as EnvironmentId}
      folder="D:/work/core"
      worktree={worktree}
      worktreeError={worktreeError}
      mode={mode}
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

const changed = (...paths: string[]) =>
  repo({
    baseRef: "origin/main",
    mergeBase: MERGE_BASE,
    changes: paths.map((path) => ({ path, kind: "A" as const })),
    changesOmitted: false,
  });

const click = (path: string) => treeRow(path)!.click();

it("keeps a closed folder closed in All files when another folder's listing arrives", async () => {
  listed.entries = [
    { path: "core", kind: "directory" },
    { path: "core/mail", kind: "directory" },
    { path: "core/mail/Mailbox.kt", kind: "file" },
    { path: "core/build.gradle.kts", kind: "file" },
    { path: "web", kind: "directory" },
  ];
  try {
    await using screen = await render(tree(null, null, "all"));
    await vi.waitFor(() => expect(treeRow("core/")).not.toBeNull());
    click("core/");
    await vi.waitFor(() => expect(treeRow("core/mail/")).not.toBeNull());
    click("core/mail/");
    await vi.waitFor(() => expect(treeRow("core/mail/Mailbox.kt")).not.toBeNull());
    click("core/");
    await vi.waitFor(() => expect(treeRow("core/mail/")).toBeNull());

    listed.entries = [...listed.entries, { path: "web/index.html", kind: "file" }];
    click("web/");
    await screen.rerender(tree(null, null, "all"));
    await vi.waitFor(() => expect(treeRow("web/index.html")).not.toBeNull());
    expect(treeRow("core/mail/")).toBeNull();

    click("core/");
    await vi.waitFor(() => expect(treeRow("core/mail/Mailbox.kt")).not.toBeNull());
  } finally {
    listed.entries = [];
  }
});

it("keeps a closed folder closed in Changes when an agent changes another file", async () => {
  await using screen = await render(tree(changed("core/A.kt", "web/a.ts")));
  await vi.waitFor(() => expect(treeRow("core/A.kt")).not.toBeNull());
  click("core/");
  await vi.waitFor(() => expect(treeRow("core/A.kt")).toBeNull());
  await screen.rerender(tree(changed("core/A.kt", "web/a.ts", "web/b.ts")));
  await vi.waitFor(() => expect(treeRow("web/b.ts")).not.toBeNull());
  expect(treeRow("core/A.kt")).toBeNull();
});

it("keeps a closed row of joined folders closed when an agent changes another file", async () => {
  await using screen = await render(tree(changed("src/main/A.kt", "src/main/B.kt", "web/a.ts")));
  await vi.waitFor(() => expect(treeRow("src/main/A.kt")).not.toBeNull());
  click("src/main/");
  await vi.waitFor(() => expect(treeRow("src/main/A.kt")).toBeNull());
  await screen.rerender(tree(changed("src/main/A.kt", "src/main/B.kt", "web/a.ts", "web/b.ts")));
  await vi.waitFor(() => expect(treeRow("web/b.ts")).not.toBeNull());
  expect(treeRow("src/main/A.kt")).toBeNull();
});
