/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { WorktreeView } from "@conditoris/client/worktree";
import { FileTree, useFileTree } from "@pierre/trees/react";
import type { EnvironmentId } from "@t3tools/contracts";
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";

import { useDirectoryEntries } from "~/components/files/useDirectoryEntries";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useTheme } from "~/hooks/useTheme";
import { T3_PIERRE_ICONS } from "~/pierre-icons";
import {
  PIERRE_TREE_UNSAFE_CSS,
  pierreTreeStyle,
  titleClippedPierreTreeRow,
} from "~/pierre-tree-theme";

import type { TreeMode } from "./ideLayout";
import type { LiveMark, LiveTree } from "./liveActivity";
import { markColour } from "./liveColours";
import {
  branchChangesByPath,
  changeCounts,
  countsFromBase,
  folderFolds,
  gitStatusEntries,
  treePaths,
} from "./worktreeModel";

// Pierre marks changed files itself; the count says how many sit under a collapsed folder.
const COUNT_COLOR = "var(--codeitoris-change-modified, var(--warning-foreground))";

const MODES: ReadonlyArray<{ readonly value: TreeMode; readonly label: string }> = [
  { value: "all", label: "All files" },
  { value: "changes", label: "Changes" },
  { value: "live", label: "Live" },
];

// The tree doesn't mark ignored files, and git can take many seconds to say which they are.
const SKIP_IGNORED = { skipIgnored: true } as const;

const NO_MARKS: ReadonlyMap<string, ReadonlyArray<LiveMark>> = new Map();

function liveDecoration(marks: ReadonlyArray<LiveMark>) {
  return {
    text: marks.map((mark) => mark.initial).join(" "),
    title: marks.map((mark) => mark.title).join("\n"),
    parts: marks.flatMap((mark, index) => [
      ...(index === 0 ? [] : [{ text: " " }]),
      { text: mark.initial, color: markColour(mark) },
    ]),
  };
}

const marksKey = (marks: ReadonlyMap<string, ReadonlyArray<LiveMark>>) =>
  [...marks].map(([path, list]) =>
    [path, ...list.map((mark) => `${mark.agentKey}:${mark.tone}`)].join("\t"),
  );

/**
 * A session's folder in one of three modes: every file with changed ones marked M, A or D, only
 * the changed files, counted from the branch's base so committed work shows too, or, in Live mode, the files in-scope agents are on, marked with each agent's
 * initial. A folder holding several repositories shows each as a top-level folder, and a folder's
 * count says how many changes sit inside, so a collapsed repository still shows them.
 */
export function WorktreeTree({
  environmentId,
  folder,
  worktree,
  worktreeError,
  mode,
  onMode,
  live,
  banner,
  selectedPath,
  onOpenFile,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly worktree: WorktreeView | null;
  /** Why the changes could not be read; null while loading and once they are. */
  readonly worktreeError: string | null;
  readonly mode: TreeMode;
  readonly onMode: (mode: TreeMode) => void;
  /** Live mode's files and marks; null in the other modes. */
  readonly live: LiveTree | null;
  /** Shown between the header and the tree. */
  readonly banner?: ReactNode;
  readonly selectedPath: string | null;
  readonly onOpenFile: (path: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const listing = useDirectoryEntries(environmentId, folder, SKIP_IGNORED);
  const changes = branchChangesByPath(worktree);
  const counts = changeCounts(changes);
  const liveMarks = live?.marks ?? NO_MARKS;
  const allChanges = [...changes].map(([path, kind]) => ({ path, kind }));
  const paths =
    live !== null ? live.paths : treePaths(listing.entries, allChanges, mode === "changes");
  const listed = mode === "all";
  const kinds = useRef(new Map<string, "file" | "directory">());
  const marks = useRef({ counts, live: liveMarks });
  const requested = useRef(new Set<string>());
  // Which folders the person left open or closed, for each mode, since every sync rebuilds the tree.
  const folds = useRef(new Map<TreeMode, ReadonlyMap<string, boolean>>());
  const syncedMode = useRef(mode);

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
      const onIt = marks.current.live.get(item.path);
      if (onIt !== undefined) return liveDecoration(onIt);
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
    const isOpen = (path: string) => {
      const item = model.getItem(path);
      return item?.isDirectory() === true && "isExpanded" in item && item.isExpanded();
    };
    folds.current.set(
      syncedMode.current,
      new Map([
        ...(folds.current.get(syncedMode.current) ?? []),
        ...folderFolds([...kinds.current.keys()], isOpen),
      ]),
    );
    syncedMode.current = mode;
    kinds.current = new Map(
      paths.map((path) => [path, path.endsWith("/") ? "directory" : "file"] as const),
    );
    marks.current = { counts, live: liveMarks };
    const folders = paths.filter((path) => path.endsWith("/"));
    const open = new Set(folders.filter((path) => folds.current.get(mode)?.get(path) ?? !listed));
    model.resetPaths(paths, { initialExpandedPaths: [...open] });
    // Pierre opens every parent of an open folder, so close the ones the person closed.
    for (const path of folders) {
      const item = open.has(path) ? null : model.getItem(path);
      if (item?.isDirectory() && "collapse" in item && item.isExpanded()) item.collapse();
    }
    model.setGitStatus(gitStatusEntries(changes));
  });
  const syncKey = [mode, ...paths, ...[...changes].map(String), ...marksKey(liveMarks)].join("\n");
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

  const emptyNote =
    mode === "changes" && allChanges.length === 0
      ? worktree === null
        ? worktreeError === null
          ? "Reading changes…"
          : null
        : countsFromBase(worktree)
          ? "Nothing changed on this branch yet."
          : "No uncommitted changes."
      : live !== null && paths.length === 0
        ? "No files edited yet, and none read in the last 5 minutes."
        : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="truncate text-xs font-medium">Files</span>
        <ToggleGroup
          aria-label="Files to show"
          variant="segmented"
          value={[mode]}
          onValueChange={(value) => {
            const next = MODES.find((option) => option.value === value[0]);
            if (next !== undefined) onMode(next.value);
          }}
        >
          {MODES.map((option) => (
            <Toggle key={option.value} value={option.value}>
              {option.label}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      {banner}
      {worktreeError !== null ? (
        <p role="alert" className="px-3 py-2 text-xs text-destructive-foreground">
          Can't read this folder's changes. {worktreeError}
        </p>
      ) : null}
      {listing.error !== null && listed ? (
        <p role="alert" className="px-3 py-2 text-xs text-destructive-foreground">
          {listing.error}
        </p>
      ) : null}
      {!listing.ready && listed && listing.error === null ? (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          Loading files…
        </p>
      ) : null}
      {emptyNote !== null ? (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          {emptyNote}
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
