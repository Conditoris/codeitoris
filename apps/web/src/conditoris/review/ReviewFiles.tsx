/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { FileDiffMetadata } from "@pierre/diffs";
import { FolderGit2Icon } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Skeleton } from "~/components/ui/skeleton";
import { resolveFileDiffPath } from "~/lib/diffRendering";
import { cn } from "~/lib/utils";

import { LoadingRows } from "../ConditorisPageShell";
import type { PullView, ThreadView } from "./githubSchemas";
import type { DiffState } from "./PullDiffSource";
import { ReviewDiff } from "./ReviewDiff";
import {
  type DraftComment,
  fileStat,
  isPlaced,
  type NewDraftComment,
  splitPath,
  threadsByPath,
} from "./reviewModel";

/** A file of the pull request: changed in the diff, or only carrying review threads. */
export interface FileEntry {
  readonly path: string;
  readonly file: FileDiffMetadata | null;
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
    return { path, file, openThreads: byPath.get(path) ?? 0 };
  });
  const listed = new Set(entries.map((entry) => entry.path));
  for (const [path, open] of byPath) {
    if (!listed.has(path)) entries.push({ path, file: null, openThreads: open });
  }
  return entries;
}

export function FileList({
  entries,
  selected,
  onSelect,
  loading,
}: {
  readonly entries: ReadonlyArray<FileEntry>;
  readonly selected: string | null;
  readonly onSelect: (path: string) => void;
  readonly loading: boolean;
}) {
  return (
    <nav aria-label="Changed files" className="flex min-h-0 flex-col border-e">
      <h3 className="px-3 pt-3 pb-1 font-medium text-muted-foreground text-xs">
        Files{entries.length === 0 ? "" : ` (${entries.length})`}
      </h3>
      <ScrollArea className="min-h-0 flex-1">
        {loading && entries.length === 0 ? (
          <div className="flex flex-col gap-2 p-3" aria-busy="true" aria-label="Loading files">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : (
          <ul className="flex flex-col p-1">
            {entries.map((entry) => {
              const { folder, file } = splitPath(entry.path);
              const stat = entry.file === null ? null : fileStat(entry.file);
              return (
                <li key={entry.path}>
                  <button
                    type="button"
                    aria-current={entry.path === selected ? "true" : undefined}
                    className={cn(
                      "flex w-full flex-col rounded-md px-2 py-1.5 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      entry.path === selected && "bg-accent",
                    )}
                    onClick={() => onSelect(entry.path)}
                  >
                    <span className="flex w-full items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{file}</span>
                      {entry.openThreads === 0 ? null : (
                        <span
                          className="text-info-foreground text-xs"
                          aria-label={`${entry.openThreads} open threads`}
                        >
                          {entry.openThreads}
                        </span>
                      )}
                    </span>
                    <span className="flex w-full gap-2 text-muted-foreground text-xs">
                      <span className="min-w-0 flex-1 truncate">{folder}</span>
                      {stat === null ? null : (
                        <span className="shrink-0 tabular-nums">
                          <span className="text-success-foreground">+{stat.additions}</span>{" "}
                          <span className="text-destructive-foreground">-{stat.deletions}</span>
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </ScrollArea>
    </nav>
  );
}

function NoCheckout({ repo, url }: { readonly repo: string; readonly url: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderGit2Icon />
        </EmptyMedia>
        <EmptyTitle>No checkout of {repo} here</EmptyTitle>
        <EmptyDescription>
          The diff comes from GitHub through a project on this machine. Add {repo} as a project to
          comment on its lines here. Threads and the review summary work without it.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" render={<a href={url} target="_blank" rel="noreferrer" />}>
          Open the changes on GitHub
        </Button>
      </EmptyContent>
    </Empty>
  );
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

export function SelectedFile({
  diff,
  entry,
  view,
  drafts,
  canComment,
  renderThread,
  onAddDraft,
  onRemoveDraft,
}: {
  readonly diff: DiffState;
  readonly entry: FileEntry | null;
  readonly view: PullView;
  readonly drafts: ReadonlyArray<DraftComment>;
  readonly canComment: boolean;
  readonly renderThread: (thread: ThreadView) => ReactNode;
  readonly onAddDraft: (draft: NewDraftComment) => void;
  readonly onRemoveDraft: (id: string) => void;
}) {
  if (diff.kind === "loading") return <LoadingRows />;
  const failed =
    diff.kind === "failed" ? (
      <Alert variant="warning">
        <AlertTitle>Couldn't load the diff</AlertTitle>
        <AlertDescription>
          GitHub didn't send the changes to this machine. Threads below still work.
        </AlertDescription>
        <AlertAction>
          <Button size="compact" variant="outline" onClick={diff.retry}>
            Try again
          </Button>
        </AlertAction>
      </Alert>
    ) : diff.kind === "unreadable" ? (
      <Alert variant="warning">
        <AlertTitle>Couldn't read the diff</AlertTitle>
        <AlertDescription>
          GitHub sent changes in a form this page can't split into files. Read them on{" "}
          <a className="underline" href={`${view.pull.url}/files`} target="_blank" rel="noreferrer">
            GitHub
          </a>
          . Threads below still work.
        </AlertDescription>
      </Alert>
    ) : null;
  if (entry === null) {
    return (
      <div className="flex flex-col gap-3 p-4">
        {failed}
        {diff.kind === "no-checkout" ? (
          <NoCheckout repo={view.pull.repo} url={`${view.pull.url}/files`} />
        ) : diff.kind === "loaded" ? (
          <p className="text-muted-foreground text-sm">This pull request changes no files.</p>
        ) : null}
      </div>
    );
  }
  const threads = view.threads.filter((thread) => thread.path === entry.path);
  const fileDrafts = drafts.filter((draft) => draft.path === entry.path);
  const placed = entry.file === null ? [] : threads.filter(isPlaced);
  const unplaced = threads.filter((thread) => !placed.includes(thread));
  return (
    <div className="flex flex-col">
      <h3 className="sticky top-0 z-10 truncate border-b bg-background px-4 py-2 font-mono text-xs">
        {entry.path}
      </h3>
      {failed === null ? null : <div className="p-4">{failed}</div>}
      {diff.kind === "no-checkout" ? (
        <div className="p-4">
          <NoCheckout repo={view.pull.repo} url={`${view.pull.url}/files`} />
        </div>
      ) : null}
      {entry.file === null ? null : entry.file.hunks.length === 0 ? (
        <p className="p-4 text-muted-foreground text-sm">
          No text changes to show for this file, such as a binary file or a rename.
        </p>
      ) : (
        <ReviewDiff
          key={entry.path}
          path={entry.path}
          file={entry.file}
          threads={placed}
          drafts={fileDrafts}
          canComment={canComment}
          renderThread={renderThread}
          onAddDraft={onAddDraft}
          onRemoveDraft={onRemoveDraft}
        />
      )}
      <FileThreads
        title={entry.file === null ? "Threads on this file" : "Outdated threads"}
        threads={unplaced}
        renderThread={renderThread}
      />
    </div>
  );
}
