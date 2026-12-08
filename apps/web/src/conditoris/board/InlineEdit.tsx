/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useState, type FormEvent } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

/**
 * A one-line form that saves on Enter and cancels on Escape, with the save's error beside it.
 * `allowEmpty` lets the person clear the value, such as handing a summary back to the agent.
 */
export function InlineEdit({
  label,
  initial,
  maxLength,
  allowEmpty = false,
  save,
  onDone,
}: {
  readonly label: string;
  readonly initial: string;
  readonly maxLength: number;
  readonly allowEmpty?: boolean;
  readonly save: (value: string) => Promise<void>;
  readonly onDone: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (saving || (trimmed === "" && !allowEmpty)) return;
    setSaving(true);
    setError(null);
    try {
      await save(trimmed);
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  return (
    <form className="flex flex-col gap-1.5" onSubmit={(event) => void submit(event)}>
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          aria-label={label}
          aria-invalid={error !== null}
          className="min-w-0 flex-1"
          maxLength={maxLength}
          value={value}
          disabled={saving}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onDone();
          }}
        />
        <Button type="submit" size="sm" disabled={saving || (value.trim() === "" && !allowEmpty)}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
    </form>
  );
}
