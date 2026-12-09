/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CorrectionKind } from "@conditoris/client/corrections";
import { type KeyboardEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";

import type { LineRange } from "../code/CodeView";
import { isWritten } from "./draftModel";
import type { CorrectionChange } from "./useCorrections";

const rangeText = ({ startLine, endLine }: LineRange) =>
  startLine === endLine ? `line ${startLine}` : `lines ${startLine} to ${endLine}`;

/**
 * Writes one correction: a note for the agent, code showing what the lines should be, or a delete
 * with a note. The file itself never changes. Ctrl+Enter saves and Escape cancels.
 */
export function CorrectionComposer({
  fileName,
  range,
  original,
  initial,
  onSave,
  onCancel,
}: {
  readonly fileName: string;
  readonly range: LineRange;
  /** The lines as they are, which the code box starts from. */
  readonly original: string;
  /** The correction being edited, or null for a new one. */
  readonly initial: CorrectionChange | null;
  readonly onSave: (change: CorrectionChange) => void;
  readonly onCancel: () => void;
}) {
  const [kind, setKind] = useState<CorrectionKind>(initial?.kind ?? "replace");
  const [note, setNote] = useState(initial?.note ?? "");
  const [code, setCode] = useState(initial?.mockup ?? original);
  // Code left as it was is no replacement, so it is not sent.
  const mockup = kind === "replace" && code !== original && code.trim() !== "" ? code : null;
  const change = { kind, note, mockup };
  const ready = isWritten(change);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && ready) {
      event.preventDefault();
      onSave(change);
    }
  };

  return (
    <section
      aria-label={`Correct ${rangeText(range)} of ${fileName}`}
      className="flex shrink-0 flex-col gap-2 border-t bg-background px-3 py-3"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {initial === null ? "Correct" : "Edit the correction on"} {rangeText(range)}
        </h2>
        <ToggleGroup
          aria-label="What to do with these lines"
          value={[kind]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === "replace" || next === "delete") setKind(next);
          }}
        >
          <Toggle value="replace">Replace</Toggle>
          <Toggle value="delete">Delete</Toggle>
        </ToggleGroup>
      </div>
      <Textarea
        autoFocus
        aria-label="Note for the agent"
        placeholder={kind === "delete" ? "Why these lines go" : "What the agent should do instead"}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        className="min-h-16"
      />
      {kind === "replace" ? (
        <Textarea
          aria-label="Code as you want it"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          spellCheck={false}
          className="min-h-24"
          style={{ fontFamily: "var(--font-mono)", fontSize: "12px" }}
        />
      ) : null}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          The file stays as it is. The agent makes the change when you send the review.
        </span>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!ready} onClick={() => onSave(change)}>
          {initial === null ? "Add correction" : "Save"}
        </Button>
      </div>
    </section>
  );
}
