/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangeKind } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { FileCodeIcon, XIcon } from "lucide-react";
import { lazy, Suspense } from "react";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

const SourcePreview = lazy(() => import("~/components/files/ReadOnlySourcePreview"));

const fileName = (path: string) => path.split("/").at(-1) ?? path;

function Notice({
  title,
  children,
}: {
  readonly title: string;
  readonly children?: string | undefined;
}) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileCodeIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {children === undefined ? null : <EmptyDescription>{children}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  );
}

function FileBody({
  environmentId,
  folder,
  path,
  change,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly path: string;
  readonly change: ChangeKind | undefined;
}) {
  const file = useProjectFileQuery(environmentId, folder, path);
  if (file.readError?.failure === "binary_file") {
    return <Notice title="Binary file">Codeitoris shows text files only.</Notice>;
  }
  if (file.data === null) {
    if (change === "D") return <Notice title="Deleted">The agent deleted this file.</Notice>;
    // Before the first answer there is neither data nor an error, which is still loading.
    if (file.isPending || (file.error === null && file.readError === null)) {
      return (
        <div role="status" className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      );
    }
    return <Notice title="Can't show this file">{file.error ?? undefined}</Notice>;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {file.data.truncated ? (
        <p className="border-b px-3 py-1 text-xs text-muted-foreground">
          Showing the start of a large file.
        </p>
      ) : null}
      <Suspense fallback={null}>
        <SourcePreview
          name={fileName(path)}
          text={file.data.contents}
          cacheKey={`${folder}:${path}`}
        />
      </Suspense>
    </div>
  );
}

/** Open files as tabs. Read-only: corrections and the editor come in a later phase. */
export function FileViewer({
  environmentId,
  folder,
  tabs,
  active,
  changes,
  onSelect,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
  readonly changes: ReadonlyMap<string, ChangeKind>;
  readonly onSelect: (path: string) => void;
  readonly onClose: (path: string) => void;
}) {
  return (
    <section aria-label="Open files" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {tabs.length === 0 ? null : (
        <div
          role="tablist"
          aria-label="Open files"
          className="flex h-9 shrink-0 overflow-x-auto border-b"
        >
          {tabs.map((path) => (
            <div
              key={path}
              className={cn(
                "group flex shrink-0 items-center gap-1 border-b-2 border-transparent pr-1 pl-3 text-xs",
                path === active ? "border-primary text-foreground" : "text-muted-foreground",
              )}
            >
              <button
                type="button"
                role="tab"
                aria-selected={path === active}
                className="h-full outline-none focus-visible:underline"
                onClick={() => onSelect(path)}
              >
                {fileName(path)}
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Close ${fileName(path)}`}
                onClick={() => onClose(path)}
              >
                <XIcon />
              </Button>
            </div>
          ))}
        </div>
      )}
      {active === null ? (
        <Notice title="No file open">
          Pick a file in the tree, or press Shift twice to find one.
        </Notice>
      ) : (
        <FileBody
          key={active}
          environmentId={environmentId}
          folder={folder}
          path={active}
          change={changes.get(active)}
        />
      )}
    </section>
  );
}
