/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningView, SuggestionView } from "@conditoris/client/memory";
import { type ReactNode, useEffect, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { holds, holdsAnywhere, learningProject, type MemberAccess } from "../memberAccess";
import { useAction } from "../useAction";
import { learningsApi, type SuggestionDecision, type SuggestionsState } from "./learningsApi";
import { SUGGESTION_KIND_LABEL, suggestionsStatusLine, usesLabel } from "./learningPresentation";

const POLL_MS = 5000;
const MAX_TEXT = 600;

type SuggestionAction = "accept" | "dismiss";

function ErrorLine({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-xs">
      {message}
    </p>
  );
}

function ConcernedLearning({
  learning,
  onOpen,
  action,
}: {
  readonly learning: LearningView;
  readonly onOpen: () => void;
  readonly action?: ReactNode;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer flex-col rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-sm">{learning.text}</span>
        <span className="text-muted-foreground text-xs">
          {learning.scope.label} · {usesLabel(learning.useCount)}
        </span>
      </button>
      {action}
    </li>
  );
}

function VetoReason({
  id,
  value,
  onChange,
}: {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        Veto reason. It becomes a correction everyone sees in the chain.
      </label>
      <Input
        id={id}
        value={value}
        maxLength={MAX_TEXT}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function MergeReview({
  originals,
  merged,
  edited,
  pending,
  onConfirm,
  onBack,
}: {
  readonly originals: ReadonlyArray<LearningView>;
  readonly merged: string;
  readonly edited: boolean;
  readonly pending: boolean;
  readonly onConfirm: () => void;
  readonly onBack: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Check the merge"
      className="flex flex-col gap-2.5 rounded-lg border p-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-xs">These are replaced</span>
          <ul aria-label="Replaced learnings" className="flex flex-col gap-1.5">
            {originals.map((learning) => (
              <li key={learning.id} className="text-muted-foreground text-sm">
                {learning.text}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-xs">
            {edited
              ? "By this new learning, with your edits"
              : "By this new learning, as the model wrote it"}
          </span>
          <p className="text-sm">{merged}</p>
        </div>
      </div>
      <span className="text-muted-foreground text-xs">
        Check that nothing from the left is missing on the right. Vetoing the new learning later
        puts these back.
      </span>
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" disabled={pending} onClick={onConfirm}>
          {pending ? <Spinner /> : null}
          Confirm merge
        </Button>
        <Button size="sm" variant="ghost-muted" disabled={pending} onClick={onBack}>
          Back
        </Button>
      </div>
    </div>
  );
}

function SuggestionRow({
  suggestion,
  access,
  onOpen,
  onDecided,
}: {
  readonly suggestion: SuggestionView;
  readonly access: MemberAccess;
  readonly onOpen: (id: string) => void;
  readonly onDecided: () => void;
}) {
  const action = useAction<SuggestionAction>();
  const [text, setText] = useState(suggestion.proposedText ?? "");
  const [reason, setReason] = useState(suggestion.reason);
  const [reviewing, setReviewing] = useState(false);
  const busy = action.pending !== null;
  const first = suggestion.learnings[0];
  const canMerge =
    first !== undefined && holds(access, "develop", learningProject(access, first.scope));

  const decided = (result: unknown) => {
    if (result !== null) onDecided();
  };
  const accept = (decision: SuggestionDecision) =>
    void action
      .run("accept", () => learningsApi.acceptSuggestion(suggestion.id, decision))
      .then(decided);
  const dismiss = () =>
    void action.run("dismiss", () => learningsApi.dismissSuggestion(suggestion.id)).then(decided);
  const vetoReason = reason.trim() === "" ? undefined : reason.trim();
  const fieldId = `suggestion-${suggestion.id}`;

  return (
    <li className="flex flex-col gap-2.5 border-t py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            <Badge variant={suggestion.kind === "contradiction" ? "warning" : "info"}>
              {SUGGESTION_KIND_LABEL[suggestion.kind]}
            </Badge>
          </span>
          <span className="text-sm">{suggestion.reason}</span>
        </div>
        <Button size="sm" variant="ghost-muted" disabled={busy} onClick={dismiss}>
          {action.pending === "dismiss" ? <Spinner /> : null}
          Dismiss
        </Button>
      </div>

      <ul aria-label="Learnings it concerns" className="flex flex-col border-l-2 pl-3">
        {suggestion.learnings.map((learning) => (
          <ConcernedLearning
            key={learning.id}
            learning={learning}
            onOpen={() => onOpen(learning.id)}
            action={
              suggestion.kind === "contradiction" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => accept({ keep: learning.id, reason: vetoReason })}
                >
                  Keep this one
                </Button>
              ) : null
            }
          />
        ))}
      </ul>

      {suggestion.kind === "merge" ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={fieldId} className="font-semibold text-xs">
            Merged learning
          </label>
          <Textarea
            id={fieldId}
            value={text}
            readOnly={reviewing}
            maxLength={MAX_TEXT}
            onChange={(event) => setText(event.target.value)}
          />
          <span className="text-muted-foreground text-xs">
            Merging records this as a new learning that the team sees, and a global one waits for a
            second look. The learnings above are marked replaced.
          </span>
          {!canMerge ? null : reviewing ? (
            <MergeReview
              originals={suggestion.learnings}
              merged={text.trim()}
              edited={text.trim() !== (suggestion.proposedText ?? "").trim()}
              pending={action.pending === "accept"}
              onConfirm={() => accept({ text: text.trim() })}
              onBack={() => setReviewing(false)}
            />
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={busy || text.trim() === ""}
              onClick={() => setReviewing(true)}
            >
              Merge
            </Button>
          )}
          {canMerge ? null : (
            <span className="text-muted-foreground text-xs">
              Merging needs develop access where these apply. You can still dismiss it.
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <VetoReason id={fieldId} value={reason} onChange={setReason} />
          {suggestion.kind === "stale" ? (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={busy || vetoReason === undefined}
              onClick={() => accept({ reason: vetoReason })}
            >
              {action.pending === "accept" ? <Spinner /> : null}
              Veto it
            </Button>
          ) : (
            <span className="text-muted-foreground text-xs">
              Pick the one that stays. The other is vetoed with this reason.
            </span>
          )}
        </div>
      )}
      <ErrorLine message={action.errorFor("accept") ?? action.errorFor("dismiss")} />
    </li>
  );
}

/**
 * The model's tidy-up suggestions on the Learnings page: merges, contradictions and stale learnings,
 * each decided by a person. Says so plainly when they are off or held by the daily spend cap.
 */
export function SuggestionsSection({
  suggestions,
  access,
  onOpen,
  onChanged,
}: {
  readonly suggestions: SuggestionsState | null;
  readonly access: MemberAccess;
  readonly onOpen: (id: string) => void;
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

  const heading = (
    <h3 id="tidy-up" className="flex items-center gap-2 font-semibold text-base">
      Tidy-up suggestions
      {view === null || view.suggestions.length === 0 ? null : (
        <Badge variant="info">{view.suggestions.length}</Badge>
      )}
    </h3>
  );

  if (suggestions === null) {
    return (
      <section aria-labelledby="tidy-up" className="flex flex-col gap-1">
        {heading}
        <p className="text-muted-foreground text-sm">
          Suggestions could not be loaded. Reload the page to try again.
        </p>
      </section>
    );
  }

  if (!suggestions.on) {
    return (
      <section aria-labelledby="tidy-up" className="flex flex-col gap-1">
        {heading}
        <p className="text-muted-foreground text-sm">{suggestions.reason}</p>
      </section>
    );
  }

  const current = suggestions.view;
  const canLook = holdsAnywhere(access, "develop") && current.state === "on" && !running;
  const lookNow = () =>
    void look
      .run("look", () => learningsApi.findSuggestions())
      .then((result) => {
        if (result !== null) onChanged();
      });

  return (
    <section aria-labelledby="tidy-up" className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading}
        {holdsAnywhere(access, "develop") ? (
          <Button
            size="sm"
            variant="outline"
            disabled={!canLook || look.pending !== null}
            onClick={lookNow}
          >
            {running || look.pending !== null ? <Spinner /> : null}
            Look now
          </Button>
        ) : null}
      </div>
      <p className="mb-1.5 text-muted-foreground text-sm">
        The model reads team learnings and points out ones that say the same thing, disagree, or
        look stale. Nothing changes until someone here accepts.
      </p>
      <p
        className={
          current.state === "cap-reached"
            ? "mb-1.5 text-warning-foreground text-xs"
            : "mb-1.5 text-muted-foreground text-xs"
        }
      >
        {suggestionsStatusLine(current)}
      </p>
      <ErrorLine message={look.errorFor("look")} />
      {current.suggestions.length === 0 ? (
        <p className="border-t pt-3 text-muted-foreground text-sm">Nothing to tidy right now.</p>
      ) : (
        <ul className="border-b">
          {current.suggestions.map((suggestion) => (
            <SuggestionRow
              key={suggestion.id}
              suggestion={suggestion}
              access={access}
              onOpen={onOpen}
              onDecided={onChanged}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
