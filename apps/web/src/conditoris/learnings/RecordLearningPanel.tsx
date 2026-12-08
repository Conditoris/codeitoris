/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { RecordedView } from "@conditoris/client/memory";
import { XIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { type LearningKind, learningsApi, type RecordRequest } from "./learningsApi";
import {
  emptyScope,
  type RecordProblem,
  recordProblem,
  type ScopeChoices,
  type ScopeDraft,
  scopeRequest,
  splitList,
} from "./learningScope";
import { ScopeFields } from "./ScopeFields";

const KIND_LABEL: Record<LearningKind, string> = {
  rule: "A rule to follow",
  fact: "A fact about the code",
  howto: "How to do something",
  correction: "A correction",
};
const KINDS = Object.keys(KIND_LABEL) as ReadonlyArray<LearningKind>;

interface Draft {
  readonly scope: ScopeDraft;
  readonly kind: LearningKind;
  readonly text: string;
  readonly rationale: string;
  readonly triggers: string;
}

function requestOf(
  draft: Draft,
): { readonly request: RecordRequest } | { readonly reason: string } {
  if (draft.text.trim() === "") return { reason: "Write the learning first." };
  const scope = scopeRequest(draft.scope);
  if (!scope.ok) return { reason: scope.reason };
  const rationale = draft.rationale.trim();
  return {
    request: {
      ...scope.scope,
      kind: draft.kind,
      text: draft.text.trim(),
      ...(rationale === "" ? {} : { rationale }),
      triggers: splitList(draft.triggers),
    },
  };
}

function ProblemNotice({ problem }: { readonly problem: RecordProblem | null }) {
  if (problem === null) return null;
  if (problem.kind === "other") {
    return (
      <p role="alert" className="text-destructive-foreground text-xs">
        {problem.message}
      </p>
    );
  }
  return (
    <Alert variant={problem.kind === "secret" ? "error" : "warning"} role="alert">
      <AlertTitle>
        {problem.kind === "secret"
          ? "This still looks like a secret"
          : "You reached the hourly limit"}
      </AlertTitle>
      <AlertDescription>{problem.message}</AlertDescription>
    </Alert>
  );
}

function Outcome({
  result,
  onOpen,
  onAnother,
}: {
  readonly result: RecordedView;
  readonly onOpen: (id: string) => void;
  readonly onAnother: () => void;
}) {
  const recorded = result.outcome === "recorded";
  const id = result.id;
  const secondLook =
    result.secondLook === "waiting" ? " Another member gives it a second look." : "";
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-semibold text-base">
        {recorded ? "Recorded" : "A live learning already says this"}
      </h2>
      <p className="text-sm">{result.text}</p>
      <p className="text-muted-foreground text-sm">
        {recorded
          ? `Saved in ${result.scope}.${secondLook}`
          : "Nothing was saved. If yours adds something, record only the difference."}
      </p>
      <div className="flex gap-2">
        {id == null ? null : (
          <Button size="sm" variant="outline" onClick={() => onOpen(id)}>
            Open it
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onAnother}>
          Record another
        </Button>
      </div>
    </div>
  );
}

/**
 * Records a learning from the page. The member previews it first with `dryRun`, so they see the
 * text after masking before anything is saved.
 */
export function RecordLearningPanel({
  choices,
  onRecorded,
  onOpen,
  onClose,
}: {
  readonly choices: ScopeChoices;
  readonly onRecorded: () => void;
  readonly onOpen: (id: string) => void;
  readonly onClose: () => void;
}) {
  const blank: Draft = {
    scope: emptyScope(choices),
    kind: "rule",
    text: "",
    rationale: "",
    triggers: "",
  };
  const [draft, setDraft] = useState<Draft>(blank);
  const [preview, setPreview] = useState<{
    readonly key: string;
    readonly view: RecordedView;
  } | null>(null);
  const [result, setResult] = useState<RecordedView | null>(null);
  const [pending, setPending] = useState<"preview" | "record" | null>(null);
  const [problem, setProblem] = useState<RecordProblem | null>(null);

  const built = requestOf(draft);
  const key = "request" in built ? JSON.stringify(built.request) : null;
  const previewed = preview !== null && preview.key === key ? preview.view : null;

  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setProblem(null);
  };

  const send = (dryRun: boolean) => {
    if (!("request" in built) || key === null) return;
    setPending(dryRun ? "preview" : "record");
    setProblem(null);
    void learningsApi.record(built.request, dryRun).then(
      (view) => {
        setPending(null);
        if (dryRun) {
          setPreview({ key, view });
          return;
        }
        setResult(view);
        if (view.outcome === "recorded") onRecorded();
      },
      (cause: unknown) => {
        setPending(null);
        setProblem(recordProblem(cause));
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(previewed === null);
  };

  return (
    <aside
      aria-label="Record a learning"
      className="flex min-h-0 w-full shrink-0 flex-col border-t bg-card lg:w-96 lg:border-t-0 lg:border-l"
    >
      <div className="flex justify-end px-3 pt-3">
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-6 pb-8">
          {result !== null ? (
            <Outcome
              result={result}
              onOpen={onOpen}
              onAnother={() => {
                setResult(null);
                setPreview(null);
                setDraft(blank);
              }}
            />
          ) : (
            <form className="flex flex-col gap-4" onSubmit={submit}>
              <div className="flex flex-col gap-1">
                <h2 className="font-semibold text-base">Record a learning</h2>
                <p className="text-muted-foreground text-sm">
                  One idea agents should know next time. You see it as stored before it is saved.
                </p>
              </div>
              <ScopeFields
                idPrefix="record"
                choices={choices}
                draft={draft.scope}
                onChange={(scope) => change({ scope })}
              />
              <div className="flex flex-col gap-1.5">
                <span id="record-kind" className="font-semibold text-sm">
                  Kind
                </span>
                <Select
                  value={draft.kind}
                  onValueChange={(kind) => kind !== null && change({ kind })}
                >
                  <SelectTrigger aria-labelledby="record-kind" size="sm">
                    <SelectValue>{KIND_LABEL[draft.kind]}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {KINDS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {KIND_LABEL[kind]}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="record-text" className="font-semibold text-sm">
                  The learning
                </label>
                <Textarea
                  id="record-text"
                  value={draft.text}
                  maxLength={2000}
                  onChange={(event) => change({ text: event.target.value })}
                />
                <span className="text-muted-foreground text-xs">
                  At most 600 characters once stored.
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="record-rationale" className="font-semibold text-sm">
                  Why, if it is not obvious
                </label>
                <Input
                  id="record-rationale"
                  value={draft.rationale}
                  maxLength={2000}
                  onChange={(event) => change({ rationale: event.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="record-triggers" className="font-semibold text-sm">
                  Triggers
                </label>
                <Input
                  id="record-triggers"
                  placeholder="deploy, staging, smoke test"
                  value={draft.triggers}
                  onChange={(event) => change({ triggers: event.target.value })}
                />
                <span className="text-muted-foreground text-xs">
                  Words that load it into a session, separated by commas.
                </span>
              </div>

              {previewed === null ? null : (
                <section aria-labelledby="record-preview" className="flex flex-col gap-1.5">
                  <h3 id="record-preview" className="font-semibold text-sm">
                    Stored as
                  </h3>
                  <p className="rounded-md border bg-background p-3 text-sm">{previewed.text}</p>
                  <span className="text-muted-foreground text-xs">{previewed.scope}</span>
                  {previewed.masked ? (
                    <Alert variant="info">
                      <AlertTitle>Part of it was masked</AlertTitle>
                      <AlertDescription>
                        Codeitoris masked part of what you wrote before storing it. The masked part
                        cannot be restored, so reword it if the meaning got lost.
                      </AlertDescription>
                    </Alert>
                  ) : null}
                </section>
              )}

              <ProblemNotice problem={problem} />
              {"reason" in built && draft.text.trim() !== "" ? (
                <span className="text-muted-foreground text-xs">{built.reason}</span>
              ) : null}
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={pending !== null || key === null}>
                  {pending === null ? null : <Spinner />}
                  {previewed === null ? "Preview" : "Record it"}
                </Button>
              </div>
            </form>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
