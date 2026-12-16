/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangeKind } from "@conditoris/client/worktree";
import { FileTree, useFileTree } from "@pierre/trees/react";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent, useRef } from "react";

import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useTheme } from "~/hooks/useTheme";
import { T3_PIERRE_ICONS } from "~/pierre-icons";
import {
  PIERRE_TREE_UNSAFE_CSS,
  pierreTreeStyle,
  titleClippedPierreTreeRow,
} from "~/pierre-tree-theme";

import { changeCounts, gitStatusEntries, treePaths } from "../ide/worktreeModel";
import type { FileEntry } from "./ReviewFiles";
import { fileStat } from "./reviewModel";

const TreeMode = Schema.Literals(["all", "changes"]);
type TreeMode = typeof TreeMode.Type;

const COUNT_COLOR = "var(--codeitoris-change-modified, var(--warning-foreground))";
const ADDED_COLOR = "var(--success-foreground)";
const REMOVED_COLOR = "var(--destructive-foreground)";
const THREAD_COLOR = "var(--info-foreground)";

/** The project at the head or only its changes, kept per person on this machine. */
export function useReviewTreeMode() {
  return useLocalStorage<TreeMode, TreeMode>("codeitoris.reviewTreeMode", "changes", TreeMode);
}

interface Marks {
  readonly counts: ReadonlyMap<string, number>;
  readonly entries: ReadonlyMap<string, FileEntry>;
}

function fileDecoration(entry: FileEntry | undefined) {
  if (entry === undefined) return null;
  const stat = entry.file === null ? null : fileStat(entry.file);
  const parts = [
    ...(stat === null
      ? []
      : [
          { text: `+${stat.additions}`, color: ADDED_COLOR },
          { text: ` -${stat.deletions}`, color: REMOVED_COLOR },
        ]),
    ...(entry.openThreads === 0 ? [] : [{ text: ` ${entry.openThreads}`, color: THREAD_COLOR }]),
  ];
  if (parts.length === 0) return null;
  const threads =
    entry.openThreads === 0
      ? ""
      : `, ${entry.openThreads} open ${entry.openThreads === 1 ? "thread" : "threads"}`;
  return {
    text: parts.map((part) => part.text).join(""),
    title:
      stat === null
        ? threads.slice(2)
        : `${stat.additions} added, ${stat.deletions} removed${threads}`,
    parts,
  };
}

/**
 * The pull request's files at the head the review reads, like the IDE's tree: the whole project
 * with changed files marked in place, or only the changes. Each changed file shows its lines added
 * and removed and its open threads, and a folder counts the changes inside.
 */
export function ReviewTree({
  listed,
  listing,
  entries,
  changes,
  selectedPath,
  onOpenFile,
}: {
  /** Every file at the head, empty until the listing loads. */
  readonly listed: ReadonlyArray<string>;
  /** Why the whole project can't show, or a note about it, or null. */
  readonly listing: {
    readonly kind: "loading" | "failed" | "partial";
    readonly message: string;
  } | null;
  readonly entries: ReadonlyArray<FileEntry>;
  readonly changes: ReadonlyMap<string, ChangeKind>;
  readonly selectedPath: string | null;
  readonly onOpenFile: (path: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [mode, setMode] = useReviewTreeMode();
  const changesOnly = mode === "changes";
  const counts = changeCounts(changes);
  const changeList = [...changes].map(([path, kind]) => ({ path, kind }));
  const paths = treePaths(
    listed.map((path) => ({ path, kind: "file" as const })),
    changeList,
    changesOnly,
  );
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  const known = useRef(new Set<string>());
  const marks = useRef<Marks>({ counts, entries: byPath });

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
      if (item.kind !== "directory") return fileDecoration(marks.current.entries.get(item.path));
      const count = marks.current.counts.get(item.path);
      return count === undefined
        ? null
        : {
            text: String(count),
            title: `${count} changed ${count === 1 ? "file" : "files"} inside`,
            parts: [{ text: String(count), color: COUNT_COLOR }],
          };
    },
  });

  const syncModel = useEffectEvent((_key: string) => {
    const expanded = [...known.current].filter((path) => {
      const item = model.getItem(path);
      return item?.isDirectory() === true && "isExpanded" in item && item.isExpanded();
    });
    known.current = new Set(paths);
    marks.current = { counts, entries: byPath };
    // Folders holding changes open, so a change is never hidden in a collapsed folder.
    const changed = paths.filter((path) => path.endsWith("/") && counts.has(path));
    model.resetPaths(paths, { initialExpandedPaths: [...new Set([...expanded, ...changed])] });
    model.setGitStatus(gitStatusEntries(changes));
  });
  const syncKey = [
    mode,
    ...paths,
    ...[...changes].map(String),
    ...entries.map((entry) => `${entry.path}:${entry.openThreads}`),
  ].join("\n");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes the listing and change marks into the imperative Pierre tree model.
  useEffect(() => syncModel(syncKey), [syncKey]);

  const reveal = useEffectEvent((path: string | null) => {
    if (path !== null && known.current.has(path)) {
      model.scrollToPath(path, { focus: false, offset: "center" });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reveals the open file in the Pierre tree model.
  useEffect(() => reveal(selectedPath), [selectedPath]);

  return (
    <nav aria-label="Pull request files" className="flex min-h-0 flex-col border-e">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <span className="truncate text-xs font-medium">Files</span>
        <ToggleGroup
          aria-label="Files to show"
          value={[mode]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === "all" || next === "changes") setMode(next);
          }}
        >
          <ToggleGroupItem value="all">All files</ToggleGroupItem>
          <ToggleGroupItem value="changes">Changes ({changes.size})</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {listing === null || changesOnly ? null : (
        <p
          role={listing.kind === "failed" ? "alert" : "status"}
          className="px-3 py-2 text-xs text-muted-foreground"
        >
          {listing.message}
        </p>
      )}
      <FileTree
        model={model}
        aria-label="Pull request files"
        className="min-h-0 flex-1 overflow-hidden"
        style={pierreTreeStyle(resolvedTheme)}
        onPointerOver={titleClippedPierreTreeRow}
      />
    </nav>
  );
}
