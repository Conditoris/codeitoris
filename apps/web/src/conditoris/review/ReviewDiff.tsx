/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import { XIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { DIFF_VIEW_UNSAFE_CSS } from "~/components/diffs/StyledDiffCodeView";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Textarea } from "~/components/ui/textarea";
import { toastManager } from "~/components/ui/toast";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import type { ThreadView } from "./githubSchemas";
import {
  type DraftComment,
  lineRangeLabel,
  newSideText,
  type NewDraftComment,
} from "./reviewModel";
import { canCommentOn } from "./reviewTreeModel";

type Side = DraftComment["side"];

interface Composing {
  readonly side: Side;
  readonly start: number;
  readonly end: number;
}

interface LineItems {
  readonly threads: ReadonlyArray<ThreadView>;
  readonly drafts: ReadonlyArray<DraftComment>;
  readonly composing: boolean;
}

let draftCount = 0;

const viewerSide = (side: Side) => (side === "LEFT" ? "deletions" : "additions");
const reviewSide = (side: string | undefined): Side => (side === "deletions" ? "LEFT" : "RIGHT");

function annotationsFor(
  threads: ReadonlyArray<ThreadView>,
  drafts: ReadonlyArray<DraftComment>,
  composing: Composing | null,
): DiffLineAnnotation<LineItems>[] {
  const byLine = new Map<string, DiffLineAnnotation<LineItems>>();
  const update = (side: Side, line: number, change: (items: LineItems) => LineItems) => {
    const key = `${side}:${line}`;
    const current = byLine.get(key) ?? {
      side: viewerSide(side),
      lineNumber: line,
      metadata: { threads: [], drafts: [], composing: false },
    };
    byLine.set(key, { ...current, metadata: change(current.metadata) });
  };
  for (const thread of threads) {
    if (thread.line === null) continue;
    update(thread.side === "LEFT" ? "LEFT" : "RIGHT", thread.line, (items) => ({
      ...items,
      threads: [...items.threads, thread],
    }));
  }
  for (const draft of drafts) {
    update(draft.side, draft.line, (items) => ({ ...items, drafts: [...items.drafts, draft] }));
  }
  if (composing !== null) {
    update(composing.side, composing.end, (items) => ({ ...items, composing: true }));
  }
  return [...byLine.values()];
}

function DraftCard({
  draft,
  onRemove,
}: {
  readonly draft: DraftComment;
  readonly onRemove: () => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 rounded-md border bg-background p-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium text-xs">Your comment, not sent yet</span>
        <span className="text-muted-foreground text-xs">{lineRangeLabel(draft)}</span>
        <Button
          className="ms-auto"
          size="icon-xs"
          variant="ghost-muted"
          aria-label="Remove this comment"
          onClick={onRemove}
        >
          <XIcon />
        </Button>
      </div>
      {draft.body.trim() === "" ? null : <p className="whitespace-pre-wrap">{draft.body}</p>}
      {draft.suggestion === null ? null : (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">Suggested change</span>
          <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-xs">
            {draft.suggestion}
          </pre>
        </div>
      )}
    </div>
  );
}

function Composer({
  file,
  composing,
  onAdd,
  onCancel,
}: {
  readonly file: FileDiffMetadata;
  readonly composing: Composing;
  readonly onAdd: (body: string, suggestion: string | null) => void;
  readonly onCancel: () => void;
}) {
  const original =
    composing.side === "RIGHT" ? newSideText(file, composing.start, composing.end) : null;
  const [body, setBody] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState(original ?? "");
  const range = {
    line: composing.end,
    startLine: composing.start === composing.end ? null : composing.start,
  };
  const empty = body.trim() === "" && !suggesting;

  const add = () => {
    if (!empty) onAdd(body, suggesting ? suggestion : null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") onCancel();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) add();
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-md border bg-background p-3 font-sans text-sm"
      onKeyDown={onKeyDown}
    >
      <span className="font-medium text-xs">Comment on {lineRangeLabel(range)}</span>
      <Textarea
        aria-label="Comment"
        placeholder="What should change here, and why"
        autoFocus
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {original === null ? null : (
        <label className="flex items-center gap-2 text-xs">
          <Checkbox
            checked={suggesting}
            onCheckedChange={(checked) => setSuggesting(checked === true)}
          />
          Suggest replacement code the author can apply on GitHub
        </label>
      )}
      {suggesting ? (
        <Textarea
          aria-label="Suggested code"
          value={suggestion}
          onChange={(event) => setSuggestion(event.target.value)}
        />
      ) : null}
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={empty} onClick={add}>
          Add to review
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <span className="ms-auto text-muted-foreground text-xs">Ctrl+Enter adds, Esc cancels</span>
      </div>
    </div>
  );
}

/**
 * One file of the pull request's diff with its review threads and the member's unsent comments
 * on their lines. Selecting lines, or the gutter's plus, starts a comment when `canComment`.
 * With `expandUnchanged` it shows the whole file, for a file loaded in full.
 */
export function ReviewDiff({
  path,
  file,
  threads,
  drafts,
  canComment,
  expandUnchanged = false,
  renderThread,
  onAddDraft,
  onRemoveDraft,
}: {
  readonly path: string;
  readonly file: FileDiffMetadata;
  readonly threads: ReadonlyArray<ThreadView>;
  readonly drafts: ReadonlyArray<DraftComment>;
  readonly canComment: boolean;
  readonly expandUnchanged?: boolean;
  readonly renderThread: (thread: ThreadView) => ReactNode;
  readonly onAddDraft: (draft: NewDraftComment) => void;
  readonly onRemoveDraft: (id: string) => void;
}) {
  const appearance = useRenderedAppearance();
  const theme = useDiffThemeName(appearance);
  const [composing, setComposing] = useState<Composing | null>(null);
  const interactive = canComment && composing === null;

  const begin = (range: SelectedLineRange | null) => {
    if (range === null) return;
    const side = reviewSide(range.endSide ?? range.side);
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end);
    if (!canCommentOn(file, side, start, end)) {
      toastManager.add({
        type: "info",
        title: "GitHub takes comments only near a change",
        description: "Pick lines inside one changed block, or the few lines around it.",
      });
      return;
    }
    setComposing({ side, start, end });
  };

  const add = (target: Composing) => (body: string, suggestion: string | null) => {
    draftCount += 1;
    onAddDraft({
      id: `draft-${draftCount}`,
      path,
      side: target.side,
      line: target.end,
      startLine: target.start === target.end ? null : target.start,
      body,
      suggestion,
    });
    setComposing(null);
  };

  return (
    <FileDiff<LineItems>
      fileDiff={file}
      options={{
        diffStyle: "unified",
        lineDiffType: "none",
        overflow: "scroll",
        disableFileHeader: true,
        expandUnchanged,
        theme,
        themeType: appearance,
        preferredHighlighter: PREFERRED_HIGHLIGHTER,
        unsafeCSS: DIFF_VIEW_UNSAFE_CSS,
        enableGutterUtility: interactive,
        enableLineSelection: interactive,
        onGutterUtilityClick: begin,
        onLineSelectionEnd: begin,
      }}
      lineAnnotations={annotationsFor(threads, drafts, composing)}
      selectedLines={
        composing === null
          ? null
          : { start: composing.start, end: composing.end, side: viewerSide(composing.side) }
      }
      renderAnnotation={(annotation) => (
        <div className="flex flex-col gap-2 px-3 py-2 font-sans">
          {annotation.metadata.threads.map((thread) => (
            <div key={thread.rootCommentId}>{renderThread(thread)}</div>
          ))}
          {annotation.metadata.drafts.map((draft) => (
            <DraftCard key={draft.id} draft={draft} onRemove={() => onRemoveDraft(draft.id)} />
          ))}
          {annotation.metadata.composing && composing !== null ? (
            <Composer
              file={file}
              composing={composing}
              onAdd={add(composing)}
              onCancel={() => setComposing(null)}
            />
          ) : null}
        </div>
      )}
    />
  );
}
