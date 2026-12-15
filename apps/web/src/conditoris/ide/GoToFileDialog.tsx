/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { EnvironmentId } from "@t3tools/contracts";
import { type KeyboardEvent, useRef, useState } from "react";

import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { useProjectPathSearch } from "~/state/queries";

const LIMIT = 50;

/**
 * IntelliJ's Go to File and Recent Files in one: with an empty query it lists the open tabs,
 * and typing searches every file in the session's folder.
 */
export function GoToFileDialog({
  open,
  onOpenChange,
  environmentId,
  folder,
  recent,
  title,
  onPick,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly environmentId: EnvironmentId;
  readonly folder: string;
  readonly recent: ReadonlyArray<string>;
  readonly title: string;
  readonly onPick: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const search = useProjectPathSearch(
    { environmentId, cwd: open ? folder : null, query, kind: "file" },
    LIMIT,
  );
  const results =
    query.trim() === ""
      ? recent
      : search.entries.filter((entry) => entry.kind === "file").map((entry) => entry.path);
  const index = Math.min(highlighted, Math.max(0, results.length - 1));

  // A closed dialog forgets its query, so it opens on the recent files again.
  const setOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
      setHighlighted(0);
    }
    onOpenChange(next);
  };
  const pick = (path: string) => {
    onPick(path);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHighlighted((index + step + results.length) % Math.max(1, results.length));
    } else if (event.key === "Enter" && results[index] !== undefined) {
      event.preventDefault();
      pick(results[index]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup className="max-w-xl" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Type to search every file in this session's folder.</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-2">
            <Input
              ref={inputRef}
              role="combobox"
              aria-expanded
              aria-controls="ide-go-to-file-results"
              aria-label="File name"
              placeholder="File name"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlighted(0);
              }}
              onKeyDown={onKeyDown}
            />
            <ul
              id="ide-go-to-file-results"
              role="listbox"
              aria-label="Files"
              className="max-h-80 overflow-y-auto"
            >
              {results.map((path, position) => (
                <li
                  key={path}
                  role="option"
                  aria-selected={position === index}
                  className={cn(
                    "cursor-pointer truncate rounded-md px-2 py-1 text-sm",
                    position === index && "bg-accent",
                  )}
                  onPointerMove={() => setHighlighted(position)}
                  onClick={() => pick(path)}
                >
                  {path}
                </li>
              ))}
            </ul>
            {results.length === 0 ? (
              <p role="status" className="text-xs text-muted-foreground">
                {query.trim() === ""
                  ? "No open files yet."
                  : search.isPending
                    ? "Searching…"
                    : (search.error ?? "No file matches.")}
              </p>
            ) : null}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
