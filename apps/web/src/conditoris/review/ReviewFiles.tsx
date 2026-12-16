/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { FileDiffMetadata } from "@pierre/diffs";
import type { ReactNode } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { resolveFileDiffPath } from "~/lib/diffRendering";

import { LoadingRows } from "../ConditorisPageShell";
import type { PullView, ThreadView } from "./githubSchemas";
import type { DiffState } from "./PullDiffSource";
import { ReviewDiff } from "./ReviewDiff";
import { type DraftComment, isPlaced, type NewDraftComment, threadsByPath } from "./reviewModel";

/** A file of the pull request: changed in the diff, or only carrying review threads. */
export interface FileEntry {
  readonly path: string;
  readonly file: FileDiffMetadata | null;
  /** It has no hunks, so only a link to GitHub shows it. */
  readonly withoutPatch: boolean;
  readonly openThreads: number;
}

export function fileEntries(
  diff: DiffState,
  threads: ReadonlyArray<ThreadView>,
): ReadonlyArray<FileEntry> {
  const byPath = new Map(threadsByPath(threads).map((group) => [group.path, group.open]));
  const files = diff.kind === "loaded" ? diff.files : [];
  const entries: FileEntry[] = files.map((file) => {
    const path = resolveFileDiffPath(file);
    return { path, file, withoutPatch: false, openThreads: byPath.get(path) ?? 0 };
  });
  for (const path of diff.kind === "loaded" ? diff.withoutPatch : []) {
    entries.push({ path, file: null, withoutPatch: true, openThreads: byPath.get(path) ?? 0 });
  }
  const listed = new Set(entries.map((entry) => entry.path));
  for (const [path, open] of byPath) {
    if (!listed.has(path))
      entries.push({ path, file: null, withoutPatch: false, openThreads: open });
  }
  return entries;
}

function FileThreads({
  title,
  threads,
  renderThread,
}: {
  readonly title: string;
  readonly threads: ReadonlyArray<ThreadView>;
  readonly renderThread: (thread: ThreadView) => ReactNode;
}) {
  if (threads.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 p-4">
      <h4 className="font-medium text-muted-foreground text-xs">{title}</h4>
      {threads.map((thread) => (
        <div key={thread.rootCommentId}>
          <p className="mb-1 text-muted-foreground text-xs">
            {thread.line === null ? "No longer on a line of the diff" : `Line ${thread.line}`}
          </p>
          {renderThread(thread)}
        </div>
      ))}
    </section>
  );
}

/** Why the diff can't show, or null. */
export function DiffProblem({ diff, view }: { readonly diff: DiffState; readonly view: PullView }) {
  if (diff.kind === "failed") {
    return (
      <Alert variant="warning">
        <AlertTitle>Couldn't load the diff</AlertTitle>
        <AlertDescription>
          GitHub didn't send the changes to this machine. Threads still work.
        </AlertDescription>
        <AlertAction>
          <Button size="compact" variant="outline" onClick={diff.retry}>
            Try again
          </Button>
        </AlertAction>
      </Alert>
    );
  }
  if (diff.kind === "unreadable") {
    return (
      <Alert variant="warning">
        <AlertTitle>Couldn't read the diff</AlertTitle>
        <AlertDescription>
          GitHub sent changes in a form this page can't split into files. Read them on{" "}
          <a className="underline" href={`${view.pull.url}/files`} target="_blank" rel="noreferrer">
            GitHub
          </a>
          . Threads still work.
        </AlertDescription>
      </Alert>
    );
  }
  return null;
}

/** What the page passes down to every file's diff for commenting. */
export interface Commenting {
  readonly view: PullView;
  readonly drafts: ReadonlyArray<DraftComment>;
  readonly canComment: boolean;
  readonly renderThread: (thread: ThreadView) => ReactNode;
  readonly onAddDraft: (draft: NewDraftComment) => void;
  readonly onRemoveDraft: (id: string) => void;
}

/**
 * One changed file: its diff with threads and the member's comments on their lines, and threads
 * that no longer sit on a line below. With `whole`, the file loaded in full, it shows the whole
 * file with the changes in place instead of the hunks alone.
 */
export function FileChanges({
  entry,
  whole,
  commenting,
}: {
  readonly entry: FileEntry;
  readonly whole?: FileDiffMetadata | undefined;
  readonly commenting: Commenting;
}) {
  const file = whole ?? entry.file;
  const { view, drafts, canComment, renderThread, onAddDraft, onRemoveDraft } = commenting;
  const threads = view.threads.filter((thread) => thread.path === entry.path);
  const fileDrafts = drafts.filter((draft) => draft.path === entry.path);
  const placed = file === null ? [] : threads.filter(isPlaced);
  const unplaced = threads.filter((thread) => !placed.includes(thread));
  return (
    <>
      {entry.withoutPatch ? (
        <p className="p-4 text-muted-foreground text-sm">
          No line changes to show for this file, as with a binary file or one too large to show
          here. See it on{" "}
          <a className="underline" href={`${view.pull.url}/files`} target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      ) : file === null ? null : file.hunks.length === 0 ? (
        <p className="p-4 text-muted-foreground text-sm">
          No text changes to show for this file, such as a binary file or a rename.
        </p>
      ) : (
        <ReviewDiff
          key={entry.path}
          path={entry.path}
          file={file}
          threads={placed}
          drafts={fileDrafts}
          canComment={canComment}
          expandUnchanged={whole !== undefined}
          renderThread={renderThread}
          onAddDraft={onAddDraft}
          onRemoveDraft={onRemoveDraft}
        />
      )}
      <FileThreads
        title={file === null ? "Threads on this file" : "Outdated threads"}
        threads={unplaced}
        renderThread={renderThread}
      />
    </>
  );
}

/** Every changed file's hunks one after another. The page shows why the diff failed, if it did. */
export function AllChanges({
  diff,
  entries,
  commenting,
  onOpen,
}: {
  readonly diff: DiffState;
  readonly entries: ReadonlyArray<FileEntry>;
  readonly commenting: Commenting;
  readonly onOpen: (path: string) => void;
}) {
  if (diff.kind === "loading") {
    return (
      <div className="flex flex-col gap-3 p-4">
        <p role="status" className="text-muted-foreground text-xs">
          {diff.message}
        </p>
        <LoadingRows />
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {diff.kind === "loaded" && entries.length === 0 ? (
        <p className="p-4 text-muted-foreground text-sm">This pull request changes no files.</p>
      ) : null}
      {entries.map((entry) => (
        <section key={entry.path} aria-label={entry.path} className="border-b">
          <h3 className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background px-4 py-1.5 text-xs">
            <span className="min-w-0 flex-1 truncate font-mono">{entry.path}</span>
            <Button size="xs" variant="ghost" onClick={() => onOpen(entry.path)}>
              Open file
            </Button>
          </h3>
          <FileChanges entry={entry} commenting={commenting} />
        </section>
      ))}
    </div>
  );
}
