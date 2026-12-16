/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { type FileDiffMetadata, hydratePartialDiff } from "@pierre/diffs";
import { XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { FileNotice, fileName } from "../ide/FilePane";
import { messageOf } from "../useBackendData";
import type { DiffState } from "./PullDiffSource";
import { AllChanges, type Commenting, type FileEntry, FileChanges } from "./ReviewFiles";

// CodeMirror and its language modes load only when an unchanged file is first opened.
const CodeView = lazy(() => import("../code/CodeView"));

type Loaded<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "loaded"; readonly value: T };

/** `load()` once per `key`, nothing while `key` is null. */
function useLoaded<T>(key: string | null, load: () => Promise<T>): Loaded<T> {
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly value: Loaded<T> } | null>(
    null,
  );
  const start = useEffectEvent(load);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads a file once its tab opens; the key names what it reads.
  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    start().then(
      (value) => {
        if (!cancelled) setLoaded({ key, value: { kind: "loaded", value } });
      },
      (error: unknown) => {
        if (!cancelled) setLoaded({ key, value: { kind: "failed", message: messageOf(error) } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);
  return loaded !== null && loaded.key === key ? loaded.value : { kind: "loading" };
}

function Loading({ label }: { readonly label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-1 items-center justify-center">
      <Spinner />
    </div>
  );
}

// A patch that already holds every line, such as an added or deleted file's, needs nothing loaded.
const loadsInFull = (file: FileDiffMetadata) =>
  file.isPartial && (file.type === "change" || file.type === "rename-changed");

/**
 * A changed file opened in a tab: the whole file at the head with the pull request's changes in
 * place, comments and threads on their lines. If the file can't load, the hunks alone.
 */
function ChangedFilePane({
  commit,
  entry,
  file,
  diff,
  commenting,
}: {
  readonly commit: string;
  readonly entry: FileEntry;
  readonly file: FileDiffMetadata;
  readonly diff: Extract<DiffState, { kind: "loaded" }>;
  readonly commenting: Commenting;
}) {
  const full = loadsInFull(file);
  const loaded = useLoaded(full ? `${commit}:${entry.path}` : null, () =>
    diff.loadFiles(file).then((files) => hydratePartialDiff("clone", file, files)),
  );
  if (full && loaded.kind === "loading") return <Loading label="Loading the file" />;
  let whole: FileDiffMetadata | undefined = file;
  if (full) whole = loaded.kind === "loaded" ? loaded.value : undefined;
  return (
    <ScrollArea className="min-h-0 flex-1">
      {loaded.kind === "failed" ? (
        <p className="border-b px-4 py-2 text-muted-foreground text-xs">
          Showing the changed lines only. {loaded.message}
        </p>
      ) : null}
      <FileChanges entry={entry} whole={whole} commenting={commenting} />
    </ScrollArea>
  );
}

/** A file the pull request leaves as it was, read-only at the head. */
function HeadFilePane({
  commit,
  path,
  read,
}: {
  readonly commit: string;
  readonly path: string;
  readonly read: (path: string) => Promise<string>;
}) {
  const text = useLoaded(`${commit}:${path}`, () => read(path));
  if (text.kind === "loading") return <Loading label="Loading the file" />;
  if (text.kind === "failed")
    return <FileNotice title="Can't show this file">{text.message}</FileNotice>;
  return (
    <Suspense fallback={<Loading label="Loading the viewer" />}>
      <CodeView
        path={path}
        text={text.value}
        marks={[]}
        reveal={null}
        onCorrect={null}
        onEdit={() => {}}
        onRemove={() => {}}
        onSelection={() => {}}
        onCursorLine={() => {}}
        original={null}
        intel={null}
      />
    </Suspense>
  );
}

function Tab({
  label,
  selected,
  onSelect,
  onClose,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onClose: (() => void) | null;
}) {
  return (
    <div
      className={cn(
        "group flex shrink-0 items-center gap-1 border-b-2 border-transparent pl-3 text-xs",
        onClose === null && "pr-3",
        selected ? "border-primary text-foreground" : "text-muted-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        className="h-full outline-none focus-visible:underline"
        onClick={onSelect}
      >
        {label}
      </button>
      {onClose === null ? null : (
        <Button variant="ghost" size="icon-xs" aria-label={`Close ${label}`} onClick={onClose}>
          <XIcon />
        </Button>
      )}
    </div>
  );
}

/**
 * The middle of the review page, laid out like the IDE's viewer: open files as tabs, and an
 * "All changes" tab that stacks every changed file's hunks. A changed file opens whole with its
 * changes in place; any other file opens read-only. `active` null is the "All changes" tab.
 */
export function ReviewWorkspace({
  commit,
  diff,
  entries,
  commenting,
  tabs,
  active,
  onSelect,
  onOpen,
  onClose,
}: {
  readonly commit: string;
  readonly diff: DiffState;
  readonly entries: ReadonlyArray<FileEntry>;
  readonly commenting: Commenting;
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
  readonly onSelect: (path: string | null) => void;
  readonly onOpen: (path: string) => void;
  readonly onClose: (path: string) => void;
}) {
  const entry =
    active === null ? undefined : entries.find((candidate) => candidate.path === active);
  const pane = () => {
    if (active === null) {
      return (
        <ScrollArea className="min-h-0 flex-1">
          <AllChanges diff={diff} entries={entries} commenting={commenting} onOpen={onOpen} />
        </ScrollArea>
      );
    }
    if (entry !== undefined && (entry.file !== null || entry.withoutPatch)) {
      if (diff.kind !== "loaded") return <Loading label="Loading the diff" />;
      if (entry.file !== null && entry.file.type !== "rename-pure") {
        return (
          <ChangedFilePane
            key={active}
            commit={commit}
            entry={entry}
            file={entry.file}
            diff={diff}
            commenting={commenting}
          />
        );
      }
      if (entry.withoutPatch) {
        return (
          <ScrollArea className="min-h-0 flex-1">
            <FileChanges entry={entry} commenting={commenting} />
          </ScrollArea>
        );
      }
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {diff.kind === "loaded" ? (
          <HeadFilePane key={active} commit={commit} path={active} read={diff.readFile} />
        ) : diff.kind === "loading" ? (
          <Loading label="Loading the diff" />
        ) : (
          <FileNotice title="Can't show this file">Files open once the diff loads.</FileNotice>
        )}
        {entry === undefined ? null : (
          <div className="max-h-[40%] shrink-0 overflow-auto border-t">
            <FileChanges entry={entry} commenting={commenting} />
          </div>
        )}
      </div>
    );
  };
  return (
    <section aria-label="Open files" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        role="tablist"
        aria-label="Open files"
        className="flex h-9 shrink-0 overflow-x-auto border-b"
      >
        <Tab
          label="All changes"
          selected={active === null}
          onSelect={() => onSelect(null)}
          onClose={null}
        />
        {tabs.map((path) => (
          <Tab
            key={path}
            label={fileName(path)}
            selected={path === active}
            onSelect={() => onSelect(path)}
            onClose={() => onClose(path)}
          />
        ))}
      </div>
      {pane()}
    </section>
  );
}
