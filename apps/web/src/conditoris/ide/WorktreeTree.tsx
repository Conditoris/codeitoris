/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { WorktreeView } from "@conditoris/client/worktree";
import { FileTree, useFileTree } from "@pierre/trees/react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef } from "react";

import { useDirectoryEntries } from "~/components/files/useDirectoryEntries";
import { Switch } from "~/components/ui/switch";
import { useTheme } from "~/hooks/useTheme";
import { T3_PIERRE_ICONS } from "~/pierre-icons";
import {
  PIERRE_TREE_UNSAFE_CSS,
  pierreTreeStyle,
  titleClippedPierreTreeRow,
} from "~/pierre-tree-theme";

import { changeCounts, changesByPath, gitStatusEntries, treePaths } from "./worktreeModel";

// Pierre marks changed files itself; the count says how many sit under a collapsed folder.
const COUNT_COLOR = "var(--codeitoris-change-modified, var(--warning-foreground))";

/**
 * The whole of a session's folder, with changed files marked M, A or D. A folder holding several
 * repositories shows each as a top-level folder, and a folder's mark counts the changes inside,
 * so a collapsed repository still shows them.
 */
export function WorktreeTree({
  environmentId,
  folder,
  worktree,
  changedOnly,
  onChangedOnly,
  selectedPath,
  onOpenFile,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly worktree: WorktreeView | null;
  readonly changedOnly: boolean;
  readonly onChangedOnly: (changedOnly: boolean) => void;
  readonly selectedPath: string | null;
  readonly onOpenFile: (path: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const listing = useDirectoryEntries(environmentId, folder);
  const changes = changesByPath(worktree);
  const counts = changeCounts(changes);
  const allChanges = (worktree?.repos ?? []).flatMap((repo) => repo.changes);
  const paths = treePaths(listing.entries, allChanges, changedOnly);
  const kinds = useRef(new Map<string, "file" | "directory">());
  const marks = useRef({ counts });
  const requested = useRef(new Set<string>());

  const { model } = useFileTree({
    density: "compact",
    flattenEmptyDirectories: true,
    initialExpansion: "closed",
    icons: T3_PIERRE_ICONS,
    paths: [],
    search: false,
    unsafeCSS: PIERRE_TREE_UNSAFE_CSS,
    dragAndDrop: { canDrop: () => false },
    onSelectionChange: (selected) => {
      const path = selected.at(-1);
      if (path !== undefined && !path.endsWith("/")) onOpenFile(path);
    },
    renderRowDecoration: ({ item }) => {
      if (item.kind === "directory") {
        const count = marks.current.counts.get(item.path);
        return count === undefined
          ? null
          : {
              text: String(count),
              title: `${count} changed ${count === 1 ? "file" : "files"} inside`,
              parts: [{ text: String(count), color: COUNT_COLOR }],
            };
      }
      return null;
    },
  });

  const syncModel = useEffectEvent((_key: string) => {
    const expanded = [...kinds.current.keys()].filter((path) => {
      const item = model.getItem(path);
      return item?.isDirectory() === true && "isExpanded" in item && item.isExpanded();
    });
    kinds.current = new Map(
      paths.map((path) => [path, path.endsWith("/") ? "directory" : "file"] as const),
    );
    marks.current = { counts };
    model.resetPaths(paths, {
      initialExpandedPaths: changedOnly ? paths.filter((path) => path.endsWith("/")) : expanded,
    });
    model.setGitStatus(gitStatusEntries(changes));
  });
  const syncKey = [String(changedOnly), ...paths, ...[...changes].map(String)].join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes the listing and change marks into the imperative Pierre tree model.
  useEffect(() => syncModel(syncKey), [syncKey]);

  const loadExpanded = useEffectEvent(() => {
    for (const path of kinds.current.keys()) {
      if (!path.endsWith("/") || requested.current.has(path)) continue;
      const item = model.getItem(path);
      if (item?.isDirectory() && "isExpanded" in item && item.isExpanded()) {
        requested.current.add(path);
        void listing.load(path.slice(0, -1));
      }
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lists a folder once the person expands it in the Pierre tree model.
  useEffect(() => model.subscribe(loadExpanded), [model]);

  const reveal = useEffectEvent((path: string | null) => {
    if (path !== null && kinds.current.has(path)) {
      model.scrollToPath(path, { focus: false, offset: "center" });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveals the open file in the Pierre tree model.
  useEffect(() => reveal(selectedPath), [selectedPath]);

  const empty = changedOnly && allChanges.length === 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="truncate text-xs font-medium">Files</span>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Changed only
          <Switch size="sm" checked={changedOnly} onCheckedChange={onChangedOnly} />
        </label>
      </div>
      {listing.error !== null && !changedOnly ? (
        <p role="alert" className="px-3 py-2 text-xs text-destructive-foreground">
          {listing.error}
        </p>
      ) : null}
      {!listing.ready && !changedOnly && listing.error === null ? (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          Loading files…
        </p>
      ) : null}
      {empty ? (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          {worktree === null ? "Reading changes…" : "No uncommitted changes."}
        </p>
      ) : (
        <FileTree
          model={model}
          aria-label="Session files"
          className="min-h-0 flex-1 overflow-hidden"
          style={pierreTreeStyle(resolvedTheme)}
          onPointerOver={titleClippedPierreTreeRow}
        />
      )}
    </div>
  );
}
