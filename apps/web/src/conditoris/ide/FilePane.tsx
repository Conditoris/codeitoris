/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { linesOf } from "@conditoris/client/corrections";
import type { ChangeKind } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { FileCodeIcon, FileDiffIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Kbd } from "~/components/ui/kbd";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";

import type { CodeIntelHandlers } from "../codeIntel/codeIntelExtension";
import type { LineRange } from "../code/CodeView";
import { isLangFile } from "../code/languages";
import { langStringOn } from "../code/minimessage";
import { CorrectionComposer } from "../corrections/CorrectionComposer";
import type { CorrectionChange, Corrections } from "../corrections/useCorrections";
import { useFileEdits } from "./useFileEdits";
import { useOriginal } from "./useOriginal";

// CodeMirror and its language modes load only when a file is first opened.
const CodeView = lazy(() => import("../code/CodeView"));
const MiniMessagePreview = lazy(() =>
  import("../code/MiniMessagePreview").then((module) => ({ default: module.MiniMessagePreview })),
);

export const fileName = (path: string) => path.split("/").at(-1) ?? path;

export function FileNotice({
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

interface Composing {
  readonly range: LineRange;
  readonly editing: { readonly id: string; readonly change: CorrectionChange } | null;
  readonly unsaved?: CorrectionChange;
}

/** A line to scroll to and select, once per request. */
export interface Reveal {
  readonly path: string;
  readonly line: number;
  readonly nonce: number;
}

/**
 * One open file: its code with the session's corrections drawn in, the correction being written,
 * and for lang files the game's rendering of the string under the cursor.
 */
export function FilePane({
  environmentId,
  folder,
  path,
  change,
  diffBase,
  corrections,
  intel,
  reveal,
  editable,
  onSelection,
  onText,
}: {
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly path: string;
  readonly change: ChangeKind | undefined;
  /** The commit the diff starts from. */
  readonly diffBase: string;
  readonly corrections: Corrections;
  readonly intel: CodeIntelHandlers;
  readonly reveal: Reveal | null;
  /** Lets the person type in the file and save it with Ctrl+S or Cmd+S. */
  readonly editable: boolean;
  readonly onSelection: (path: string, range: LineRange) => void;
  readonly onText: (path: string, text: string | null) => void;
}) {
  const file = useProjectFileQuery(environmentId, folder, path);
  const edits = useFileEdits(environmentId, folder, path);
  const [composing, setComposing] = useState<Composing | null>(null);
  const [selection, setSelection] = useState<LineRange>({ startLine: 1, endLine: 1 });
  const [langString, setLangString] = useState<string | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const original = useOriginal(folder, path, diffBase, showChanges && change === "M");

  if (file.readError?.failure === "binary_file") {
    return <FileNotice title="Binary file">Codeitoris shows text files only.</FileNotice>;
  }
  if (file.data === null) {
    if (change === "D")
      return <FileNotice title="Deleted">The agent deleted this file.</FileNotice>;
    // Before the first answer there is neither data nor an error, which is still loading.
    if (file.isPending || (file.error === null && file.readError === null)) {
      return (
        <div
          role="status"
          aria-label="Loading the file"
          className="flex flex-1 items-center justify-center"
        >
          <Spinner />
        </div>
      );
    }
    return <FileNotice title="Can't show this file">{file.error ?? undefined}</FileNotice>;
  }

  const text = file.data.contents;
  const truncated = file.data.truncated;
  const lines = linesOf(text);
  const canEdit = editable && !truncated && file.data.readOnly !== true;
  // A file shown only in part can't anchor a correction, and a sent review can't change. Unsaved
  // edits would anchor it to lines the file on disk doesn't have.
  const canCorrect =
    !truncated &&
    !edits.dirty &&
    (corrections.enabled
      ? !corrections.sent && !corrections.loading
      : corrections.connect !== null);
  const lang = isLangFile(path);

  const startComposing = (range: LineRange) => {
    if (!canCorrect) return;
    if (corrections.enabled || corrections.connect === null) {
      setComposing({ range, editing: null });
      return;
    }
    void corrections.connect().then((failure) => {
      if (failure === null) {
        setComposing({ range, editing: null });
        return;
      }
      toastManager.add({
        type: "warning",
        title: "This thread can't take corrections yet",
        description: failure,
      });
    });
  };

  const save = (next: CorrectionChange) => {
    const current = composing;
    setComposing(null);
    if (current === null) return;
    if (current.editing !== null) {
      corrections.edit(path, current.editing.id, next);
      return;
    }
    void corrections.write(path, text, current.range, next).then((result) => {
      if (result.kind === "refused") {
        // Reopened with what the person wrote, so a refusal loses nothing.
        setComposing({ range: current.range, editing: null, unsaved: next });
        toastManager.add({
          type: "warning",
          title: "Correction not saved",
          description: result.message,
        });
      } else if (result.kind === "savedWithoutOriginal") {
        toastManager.add({
          type: "warning",
          title: "Correction saved without its original code",
          description: `This machine couldn't keep a copy, so if the agent edits these lines the correction may not find its place: ${result.message}`,
        });
      }
    });
  };

  const editExisting = (id: string) => {
    const draftFile = corrections.files.find((entry) => entry.path === path);
    const correction = draftFile?.corrections.find((entry) => entry.id === id);
    const mark = corrections.marksFor(path).find((entry) => entry.id === id);
    if (correction === undefined || mark === undefined || corrections.sent) return;
    setComposing({
      range: { startLine: mark.startLine, endLine: mark.endLine },
      editing: {
        id,
        change: { kind: correction.kind, note: correction.note, mockup: correction.mockup },
      },
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b px-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {truncated
            ? editable
              ? "Showing the start of a large file, so it can't be edited or take corrections."
              : "Showing the start of a large file, so it can't take corrections."
            : path}
        </span>
        {edits.dirty ? (
          <span>
            Unsaved <Kbd>Ctrl+S</Kbd>
          </span>
        ) : null}
        {original.kind === "failed" ? <span>{original.message}</span> : null}
        {change === "M" && !truncated ? (
          <Button
            size="xs"
            variant="ghost"
            aria-pressed={showChanges}
            onClick={() => setShowChanges((shown) => !shown)}
          >
            <FileDiffIcon />
            {original.kind === "loading" ? "Loading changes" : "Changes"}
          </Button>
        ) : null}
        {canCorrect ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => startComposing(selection)}
            aria-keyshortcuts="Alt+Enter"
          >
            Correct{" "}
            {selection.startLine === selection.endLine
              ? `line ${selection.startLine}`
              : `lines ${selection.startLine} to ${selection.endLine}`}
            <Kbd>Alt+Enter</Kbd>
          </Button>
        ) : null}
      </div>
      <Suspense
        fallback={
          <div
            role="status"
            aria-label="Loading the viewer"
            className="flex flex-1 items-center justify-center"
          >
            <Spinner />
          </div>
        }
      >
        <CodeView
          path={path}
          text={text}
          marks={corrections.marksFor(path)}
          reveal={reveal !== null && reveal.path === path ? reveal : null}
          onCorrect={canCorrect ? startComposing : null}
          onEdit={editExisting}
          onRemove={(id) => corrections.remove(path, id)}
          onSelection={(range) => {
            setSelection(range);
            onSelection(path, range);
            onText(path, text);
          }}
          onCursorLine={(line) => setLangString(lang ? langStringOn(line) : null)}
          original={original.kind === "loaded" ? original.text : null}
          intel={intel}
          onChange={canEdit ? edits.change : null}
          onSave={canEdit ? () => void edits.save() : null}
        />
        {langString === null ? null : (
          <div className="shrink-0 border-t px-3 py-2">
            <MiniMessagePreview text={langString} />
          </div>
        )}
      </Suspense>
      {composing === null ? null : (
        <CorrectionComposer
          key={`${composing.range.startLine}:${composing.range.endLine}:${composing.editing?.id ?? ""}`}
          fileName={fileName(path)}
          range={composing.range}
          original={lines.slice(composing.range.startLine - 1, composing.range.endLine).join("\n")}
          initial={composing.editing?.change ?? composing.unsaved ?? null}
          onSave={save}
          onCancel={() => setComposing(null)}
        />
      )}
    </div>
  );
}
