/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangeKind, WorktreeView } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { Columns2Icon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";

import type { LineRange } from "../code/CodeView";
import { ReviewPopover } from "../corrections/ReviewPopover";
import type { Corrections } from "../corrections/useCorrections";
import { CodeIntelResults } from "../codeIntel/CodeIntelResults";
import { FileNotice, fileName, FilePane, type Reveal } from "./FilePane";
import { useUnsaved } from "./useFileEdits";
import { useCodeIntel } from "../codeIntel/useCodeIntel";

function UnsavedDot({
  environmentId,
  folder,
  path,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly path: string;
}) {
  if (!useUnsaved(environmentId, folder, path)) return null;
  return <span role="img" aria-label="Unsaved" className="size-1.5 rounded-full bg-foreground" />;
}

function Tabs({
  environmentId,
  folder,
  label,
  tabs,
  active,
  onSelect,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly label: string;
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
  readonly onSelect: (path: string) => void;
  readonly onClose: ((path: string) => void) | null;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 overflow-x-auto">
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
          <UnsavedDot environmentId={environmentId} folder={folder} path={path} />
          {onClose === null ? null : (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Close ${fileName(path)}`}
              onClick={() => onClose(path)}
            >
              <XIcon />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

const HEAD = () => "HEAD";

// The split opens on another open file, since the same file twice shows nothing new.
const besideOf = (tabs: ReadonlyArray<string>, active: string | null) =>
  tabs.findLast((tab) => tab !== active) ?? active;

/**
 * Open files as tabs, with an optional second pane beside the first. With `editable` a person
 * types in a file and saves it; otherwise they change code by writing corrections, which the
 * agent makes once the review is sent.
 */
export function FileViewer({
  environmentId,
  folder,
  tabs,
  active,
  changes,
  diffBase = HEAD,
  worktree,
  corrections,
  pull,
  reveal,
  editable = false,
  onSelect,
  onClose,
  onOpenAt,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
  readonly changes: ReadonlyMap<string, ChangeKind>;
  /** The commit a changed file's diff starts from. HEAD unless given. */
  readonly diffBase?: (path: string) => string;
  readonly worktree: WorktreeView | null;
  readonly corrections: Corrections;
  readonly pull: { readonly repository: string; readonly number: number } | null;
  readonly reveal: Reveal | null;
  readonly editable?: boolean;
  readonly onSelect: (path: string) => void;
  readonly onClose: (path: string) => void;
  readonly onOpenAt: (path: string, line: number) => void;
}) {
  const [split, setSplit] = useState<string | null>(null);
  const intel = useCodeIntel(folder, onOpenAt);
  // The last selection and text in each shown file, so an unplaced correction can be placed again.
  const selections = useRef(new Map<string, LineRange>());
  const texts = useRef(new Map<string, string>());
  const shown = split === null || tabs.includes(split) ? split : null;
  const visible = new Set([active, shown].filter((path): path is string => path !== null));

  const onSelection = (path: string, range: LineRange) => selections.current.set(path, range);
  const onText = (path: string, text: string | null) => {
    if (text === null) texts.current.delete(path);
    else texts.current.set(path, text);
  };
  const canPlace = (path: string) => visible.has(path) && selections.current.has(path);
  const placeAgain = (path: string, id: string) => {
    const range = selections.current.get(path);
    const text = texts.current.get(path);
    if (range === undefined || text === undefined) return;
    void corrections.placeAgain(path, text, id, range).then((refused) => {
      if (refused !== null) {
        toastManager.add({ type: "warning", title: "Correction not placed", description: refused });
      }
    });
  };

  const pane = (path: string | null) =>
    path === null ? (
      <FileNotice title="No file open">
        Pick a file in the tree, or press Shift twice to find one.
      </FileNotice>
    ) : (
      <FilePane
        key={path}
        environmentId={environmentId}
        folder={folder}
        path={path}
        change={changes.get(path)}
        diffBase={diffBase(path)}
        corrections={corrections}
        intel={intel.handlersFor(path)}
        reveal={reveal}
        editable={editable}
        onSelection={onSelection}
        onText={onText}
      />
    );

  return (
    <section aria-label="Open files" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b pr-2">
        <Tabs
          environmentId={environmentId}
          folder={folder}
          label="Open files"
          tabs={tabs}
          active={active}
          onSelect={onSelect}
          onClose={onClose}
        />
        <Button
          size="xs"
          variant="ghost"
          aria-pressed={shown !== null}
          disabled={tabs.length === 0}
          onClick={() => setSplit(shown === null ? besideOf(tabs, active) : null)}
        >
          <Columns2Icon />
          Split
        </Button>
        {corrections.enabled ? (
          <ReviewPopover
            corrections={corrections}
            worktree={worktree}
            pull={pull}
            canPlace={canPlace}
            onOpen={onOpenAt}
            onPlace={placeAgain}
          />
        ) : null}
      </div>
      {shown === null ? (
        pane(active)
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{pane(active)}</div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col border-l">
            <div className="flex h-8 shrink-0 items-center border-b">
              <Tabs
                environmentId={environmentId}
                folder={folder}
                label="Files in the second pane"
                tabs={tabs}
                active={shown}
                onSelect={setSplit}
                onClose={null}
              />
            </div>
            {pane(shown)}
          </div>
        </div>
      )}
      {intel.results === null ? null : (
        <CodeIntelResults
          results={intel.results}
          onOpenAt={onOpenAt}
          onClose={intel.closeResults}
        />
      )}
    </section>
  );
}
