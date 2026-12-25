/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { SuggestionView } from "@conditoris/client/memory";
import { useEffect } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { KnowledgeRow } from "../knowledge/KnowledgeLayout";
import { holdsAnywhere, type MemberAccess } from "../memberAccess";
import { useAction } from "../useAction";
import { learningsApi, type SuggestionsState } from "./learningsApi";
import {
  SUGGESTION_KIND_BADGE,
  SUGGESTION_KIND_LABEL,
  suggestionsStatusLine,
} from "./learningPresentation";

const POLL_MS = 5000;

const Note = ({ text, warning = false }: { readonly text: string; readonly warning?: boolean }) => (
  <p className={cn("text-xs", warning ? "text-warning-foreground" : "text-muted-foreground")}>
    {text}
  </p>
);

/**
 * The model's suggestions to merge or veto learnings, each decided by a person. Says so plainly
 * when they are off or held by the daily spend cap.
 */
export function TidyUpList({
  suggestions,
  shown,
  access,
  selectedId,
  onSelect,
  onChanged,
}: {
  readonly suggestions: SuggestionsState | null;
  /** The suggestions that match the search. */
  readonly shown: ReadonlyArray<SuggestionView>;
  readonly access: MemberAccess;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onChanged: () => void;
}) {
  const look = useAction<"look">();
  const view = suggestions?.on === true ? suggestions.view : null;
  const running = view?.running === true;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads while a run is looking, so its suggestions appear without a manual refresh.
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(onChanged, POLL_MS);
    return () => clearTimeout(timer);
  }, [running, onChanged]);

  const lookNow = () =>
    void look
      .run("look", () => learningsApi.findSuggestions())
      .then((result) => {
        if (result !== null) onChanged();
      });
  const lookError = look.errorFor("look");

  return (
    <section aria-labelledby="tidy-up" className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center justify-between gap-3 px-2.5">
        <h3 id="tidy-up" className="font-semibold text-muted-foreground text-xs">
          Tidy-up suggestions
        </h3>
        {view !== null && holdsAnywhere(access, "develop") ? (
          <Button
            size="xs"
            variant="outline"
            disabled={view.state !== "on" || running || look.pending !== null}
            onClick={lookNow}
          >
            {running || look.pending !== null ? <Spinner /> : null}
            Look now
          </Button>
        ) : null}
      </div>
      {shown.length === 0 ? null : (
        <ul aria-label="Tidy-up suggestions" className="flex flex-col gap-px">
          {shown.map((suggestion) => (
            <KnowledgeRow
              key={suggestion.id}
              title={suggestion.reason}
              note={
                suggestion.learnings.length === 1
                  ? "1 learning"
                  : `${suggestion.learnings.length} learnings`
              }
              badge={
                <Badge variant={SUGGESTION_KIND_BADGE[suggestion.kind]}>
                  {SUGGESTION_KIND_LABEL[suggestion.kind]}
                </Badge>
              }
              selected={suggestion.id === selectedId}
              onSelect={() => onSelect(suggestion.id)}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-1 px-2.5">
        {suggestions === null ? (
          <Note text="Suggestions could not be loaded. Reload the page to try again." />
        ) : !suggestions.on ? (
          <Note text={suggestions.reason} />
        ) : (
          <>
            {suggestions.view.suggestions.length === 0 ? (
              <Note text="Nothing to tidy right now." />
            ) : null}
            <Note
              text={suggestionsStatusLine(suggestions.view)}
              warning={suggestions.view.state === "cap-reached"}
            />
          </>
        )}
        {lookError === null ? null : (
          <p role="alert" className="text-destructive-foreground text-xs">
            {lookError}
          </p>
        )}
      </div>
    </section>
  );
}
