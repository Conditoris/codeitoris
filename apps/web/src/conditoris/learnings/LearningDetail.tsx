/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningDetailView, LearningView } from "@conditoris/client/memory";
import { XIcon } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Badge } from "~/components/ui/badge";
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
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

import { describeAge } from "../connectionPresentation";
import { holds, learningProject, type MemberAccess } from "../memberAccess";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { learningsApi, type ScopeRequest } from "./learningsApi";
import { emptyScope, type ScopeChoices, scopeRequest } from "./learningScope";
import { ScopeFields } from "./ScopeFields";
import {
  authorLabel,
  chainVerb,
  PRIORITY_LABEL,
  priorityChoices,
  secondLookLine,
  usesLabel,
} from "./learningPresentation";

type DetailAction = "confirm" | "priority" | "veto" | "edit" | "delete" | "move";

function ErrorLine({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-xs">
      {message}
    </p>
  );
}

function VetoChain({
  chain,
  currentId,
  onOpen,
}: {
  readonly chain: ReadonlyArray<LearningView>;
  readonly currentId: string;
  readonly onOpen: (id: string) => void;
}) {
  const [now] = useState(() => Date.now());
  return (
    <section aria-labelledby="veto-chain" className="flex flex-col gap-2.5">
      <h3 id="veto-chain" className="font-semibold text-sm">
        How it got here
      </h3>
      <ol className="flex flex-col gap-3">
        {chain.map((link, index) => {
          const live = link.status === "live";
          return (
            <li key={link.id} className="grid grid-cols-[0.875rem_minmax(0,1fr)] gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "mt-1.5 size-2.5 rounded-full border-2",
                  live ? "border-primary" : "border-muted-foreground/60",
                )}
              />
              <span className="flex flex-col">
                <span className="text-muted-foreground text-xs">
                  {authorLabel(link)} {chainVerb(link, index)} · {describeAge(link.createdAt, now)}
                  {live ? " · current" : ""}
                </span>
                {link.id === currentId ? (
                  <span
                    className={cn(live ? "text-foreground" : "text-muted-foreground line-through")}
                  >
                    {link.text}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpen(link.id)}
                    className={cn(
                      "cursor-pointer text-left underline-offset-4 hover:underline",
                      live ? "text-foreground" : "text-muted-foreground line-through",
                    )}
                  >
                    {link.text}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function PriorityControl({
  learning,
  canRaise,
  pending,
  onChange,
}: {
  readonly learning: LearningView;
  readonly canRaise: boolean;
  readonly pending: boolean;
  readonly onChange: (priority: number) => void;
}) {
  const choices = priorityChoices(learning.priority, canRaise);
  const label = PRIORITY_LABEL[learning.priority] ?? `Priority ${learning.priority}`;
  return (
    <div className="flex flex-col gap-1.5">
      <span id="priority-label" className="font-semibold text-sm">
        When agents see it
      </span>
      {choices.length === 1 ? (
        <span className="text-sm">{label}</span>
      ) : (
        <Select
          value={String(learning.priority)}
          disabled={pending}
          onValueChange={(value) => {
            if (value !== null && Number(value) !== learning.priority) onChange(Number(value));
          }}
        >
          <SelectTrigger aria-labelledby="priority-label" size="sm">
            <SelectValue>{label}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {choices.map((priority) => (
              <SelectItem key={priority} value={String(priority)}>
                {PRIORITY_LABEL[priority]}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
      {canRaise ? null : (
        <span className="text-muted-foreground text-xs">
          Raising it needs develop access where it applies. Anyone can lower it.
        </span>
      )}
    </div>
  );
}

function VetoForm({
  pending,
  error,
  onVeto,
}: {
  readonly pending: boolean;
  readonly error: string | null;
  readonly onVeto: (reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim() === "") return;
    if (await onVeto(reason.trim())) setReason("");
  };
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
      <label htmlFor="veto-reason" className="font-semibold text-sm">
        Think it's wrong?
      </label>
      <Input
        id="veto-reason"
        placeholder="Say why in one line"
        value={reason}
        maxLength={600}
        onChange={(event) => setReason(event.target.value)}
      />
      <span className="text-muted-foreground text-xs">
        It leaves every brief at once. Your reason takes its place as a correction, and everyone
        sees it here.
      </span>
      <ErrorLine message={error} />
      <Button
        type="submit"
        variant="outline"
        className="self-start"
        disabled={pending || reason.trim() === ""}
      >
        {pending ? <Spinner /> : null}
        Veto
      </Button>
    </form>
  );
}

function MoveToTeamForm({
  choices,
  action,
  onMove,
  onCancel,
}: {
  readonly choices: ScopeChoices;
  readonly action: ReturnType<typeof useAction<DetailAction>>;
  readonly onMove: (scope: ScopeRequest) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => emptyScope(choices));
  const request = scopeRequest(draft);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (request.ok) onMove(request.scope);
  };
  return (
    <form className="flex flex-col gap-3 border-t pt-4" onSubmit={submit}>
      <div className="flex flex-col gap-1">
        <span className="font-semibold text-sm">Move to the team</span>
        <span className="text-muted-foreground text-xs">
          The team sees it from then on and can veto it. It starts by loading on its triggers.
        </span>
      </div>
      <ScopeFields idPrefix="move" choices={choices} draft={draft} onChange={setDraft} />
      {request.ok ? null : <span className="text-muted-foreground text-xs">{request.reason}</span>}
      <ErrorLine message={action.errorFor("move")} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={action.pending === "move" || !request.ok}>
          {action.pending === "move" ? <Spinner /> : null}
          Move
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function PersonalControls({
  learning,
  moveChoices,
  action,
  onSave,
  onDelete,
  onMove,
}: {
  readonly learning: LearningView;
  readonly moveChoices: ScopeChoices;
  readonly action: ReturnType<typeof useAction<DetailAction>>;
  readonly onSave: (text: string) => Promise<boolean>;
  readonly onDelete: () => void;
  readonly onMove: (scope: ScopeRequest) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  if (moving) {
    return (
      <MoveToTeamForm
        choices={moveChoices}
        action={action}
        onMove={onMove}
        onCancel={() => setMoving(false)}
      />
    );
  }
  if (draft === null) {
    return (
      <div className="flex flex-col gap-2 border-t pt-4">
        <span className="text-muted-foreground text-xs">
          Personal. Only you see it, and nobody else can veto it.
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setDraft(learning.text)}>
            Edit
          </Button>
          {moveChoices.levels.length === 0 ? null : (
            <Button size="sm" variant="outline" onClick={() => setMoving(true)}>
              Move to team
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost-destructive"
            disabled={action.pending === "delete"}
            onClick={onDelete}
          >
            {action.pending === "delete" ? <Spinner /> : null}
            Delete
          </Button>
        </div>
        <ErrorLine message={action.errorFor("delete")} />
      </div>
    );
  }
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (await onSave(draft.trim())) setDraft(null);
  };
  return (
    <form className="flex flex-col gap-2 border-t pt-4" onSubmit={(event) => void save(event)}>
      <label htmlFor="personal-text" className="font-semibold text-sm">
        Edit your learning
      </label>
      <Textarea
        id="personal-text"
        value={draft}
        maxLength={600}
        onChange={(event) => setDraft(event.target.value)}
      />
      <ErrorLine message={action.errorFor("edit")} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={action.pending === "edit" || draft.trim() === ""}>
          {action.pending === "edit" ? <Spinner /> : null}
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Provenance({ learning }: { readonly learning: LearningView }) {
  const commit = learning.sourceCommit?.slice(0, 10);
  return (
    <section aria-labelledby="provenance" className="flex flex-col gap-1.5 border-t pt-4">
      <h3 id="provenance" className="font-semibold text-sm">
        Where it came from
      </h3>
      <p className="text-muted-foreground text-sm">
        {learning.author.seed === true
          ? "Imported from the seed data"
          : `Recorded by ${authorLabel(learning)}`}
        {" · "}
        {new Date(learning.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
        {learning.confidence == null ? "" : ` · ${learning.confidence} confidence`}
      </p>
      {learning.sourceRepo == null ? null : (
        <p className="font-mono text-muted-foreground text-xs">
          {learning.sourceRepo}
          {commit === undefined ? "" : `@${commit}`}
        </p>
      )}
      {learning.evidence.map((evidence) => (
        <blockquote
          key={`${evidence.source}:${evidence.quote}`}
          className="flex flex-col gap-0.5 text-sm"
        >
          <span className="text-foreground/90">"{evidence.quote}"</span>
          <span className="text-muted-foreground text-xs">
            {evidence.source}
            {evidence.date == null ? "" : ` · ${evidence.date}`}
          </span>
        </blockquote>
      ))}
    </section>
  );
}

function DetailBody({
  detail,
  access,
  moveChoices,
  onChanged,
  onOpen,
  onReplaced,
  onDeleted,
}: {
  readonly detail: LearningDetailView;
  readonly access: MemberAccess;
  readonly moveChoices: ScopeChoices;
  readonly onChanged: () => void;
  readonly onOpen: (id: string) => void;
  readonly onReplaced: () => void;
  readonly onDeleted: () => void;
}) {
  const action = useAction<DetailAction>();
  const learning = detail.learning;
  const personal = learning.scope.level === "personal";
  const live = learning.status === "live";
  const canRaise = personal || holds(access, "develop", learningProject(access, learning.scope));
  const secondLook = secondLookLine(learning);
  const replacement = learning.supersededBy ?? null;

  const changed = <A,>(result: A | null) => {
    if (result === null) return false;
    onChanged();
    onReplaced();
    return true;
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-xs">
          {learning.scope.label} · {learning.kind} · {usesLabel(learning.useCount)} ·{" "}
          {learning.tokens} tokens each
        </span>
        <h2 className="font-semibold text-base leading-snug">{learning.text}</h2>
        {learning.rationale == null ? null : (
          <p className="text-muted-foreground text-sm">{learning.rationale}</p>
        )}
        {learning.triggers.length === 0 ? null : (
          <div className="flex flex-wrap gap-1 pt-1" aria-label="Triggers">
            {learning.triggers.map((trigger) => (
              <Badge key={trigger} variant="outline">
                <code>{trigger}</code>
              </Badge>
            ))}
          </div>
        )}
      </div>

      {learning.veto == null ? null : (
        <p className="text-sm">
          <Badge variant="error">Vetoed</Badge> {learning.veto.byName}:{" "}
          <span className="text-muted-foreground">{learning.veto.reason}</span>
        </p>
      )}
      {learning.status === "superseded" ? (
        <p className="text-muted-foreground text-sm">
          A newer learning replaced this one.{" "}
          {replacement === null ? null : (
            <button
              type="button"
              className="cursor-pointer text-foreground underline-offset-4 hover:underline"
              onClick={() => onOpen(replacement)}
            >
              Open the merged learning
            </button>
          )}
        </p>
      ) : null}

      {secondLook === null ? null : (
        <div className="flex flex-col gap-2">
          <p className="text-sm">{secondLook}</p>
          {learning.secondLook.state === "waiting" && !learning.mine && live ? (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={action.pending === "confirm"}
              onClick={() =>
                void action.run("confirm", () => learningsApi.confirm(learning.id)).then(changed)
              }
            >
              {action.pending === "confirm" ? <Spinner /> : null}
              Looks right
            </Button>
          ) : null}
          <ErrorLine message={action.errorFor("confirm")} />
        </div>
      )}

      {live ? (
        <div className="flex flex-col gap-1">
          <PriorityControl
            learning={learning}
            canRaise={canRaise}
            pending={action.pending === "priority"}
            onChange={(priority) =>
              void action
                .run("priority", () => learningsApi.setPriority(learning.id, priority))
                .then(changed)
            }
          />
          <ErrorLine message={action.errorFor("priority")} />
        </div>
      ) : null}

      {detail.chain.length > 1 ? (
        <VetoChain chain={detail.chain} currentId={learning.id} onOpen={onOpen} />
      ) : null}

      {live && !personal ? (
        <VetoForm
          pending={action.pending === "veto"}
          error={action.errorFor("veto")}
          onVeto={(reason) =>
            action.run("veto", () => learningsApi.veto(learning.id, reason)).then(changed)
          }
        />
      ) : null}

      {live && personal && learning.mine ? (
        <PersonalControls
          learning={learning}
          moveChoices={moveChoices}
          action={action}
          onMove={(scope) =>
            void action.run("move", () => learningsApi.moveToTeam(learning.id, scope)).then(changed)
          }
          onSave={(text) =>
            action.run("edit", () => learningsApi.editPersonal(learning.id, text)).then(changed)
          }
          onDelete={() =>
            void action
              .run("delete", () => learningsApi.deletePersonal(learning.id))
              .then((result) => {
                if (result === null) return;
                onChanged();
                onDeleted();
              })
          }
        />
      ) : null}

      <Provenance learning={learning} />
    </div>
  );
}

/** The panel beside the list for one learning: its chain, priority, veto and provenance. */
export function LearningDetail({
  id,
  access,
  moveChoices,
  onChanged,
  onOpen,
  onClose,
}: {
  readonly id: string;
  readonly access: MemberAccess;
  readonly moveChoices: ScopeChoices;
  readonly onChanged: () => void;
  readonly onOpen: (id: string) => void;
  readonly onClose: () => void;
}) {
  const { state, reload } = useBackendData(id, learningsApi.detail);
  return (
    <aside
      aria-label="Selected learning"
      className="flex min-h-0 w-full shrink-0 flex-col border-t bg-card lg:w-96 lg:border-t-0 lg:border-l"
    >
      <div className="flex justify-end px-3 pt-3">
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-6 pb-8">
          {state.kind === "loading" ? (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : state.kind === "failed" ? (
            <div className="flex flex-col gap-2">
              <ErrorLine message={state.message} />
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => void reload()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <DetailBody
              detail={state.data}
              access={access}
              moveChoices={moveChoices}
              onChanged={onChanged}
              onOpen={onOpen}
              onReplaced={() => void reload()}
              onDeleted={onClose}
            />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
