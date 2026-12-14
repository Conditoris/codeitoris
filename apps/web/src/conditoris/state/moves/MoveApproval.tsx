/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import type { MoveView, PipelineView } from "@conditoris/client/pipeline";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";

import { needsTypedEnvironment, viewerBlock } from "../../deploy/deployModel";
import { useViewer } from "../../deploy/pendingActionsStore";
import { useNow } from "../../board/useNow";
import { StatusPill } from "../../StatusPill";
import { networkName } from "../pipelineModel";
import { movePhase, people, stepNote, stepPill } from "./moveModel";
import { Heading, StepList } from "./MoveParts";
import { approveAction } from "./startMove";
import { confirmCalls } from "../../deploy/confirmCalls";

const shortHash = (hash: string) => hash.slice(0, 8);

/** Who approved a move and who it waits for. */
export function People({
  action,
  network,
}: {
  readonly action: PendingActionView;
  readonly network: string;
}) {
  return (
    <ul aria-label="Approvals" className="flex flex-col gap-1.5 text-sm">
      {people(action, network).map((person) => (
        <li key={person.name} className="flex items-center justify-between gap-3">
          <span className="min-w-0">{person.name}</span>
          {person.approved ? (
            <StatusPill tone="success" glyph="done" label="Approved" />
          ) : (
            <StatusPill tone="neutral" glyph="not-started" label="Asked in their inbox" />
          )}
        </li>
      ))}
    </ul>
  );
}

/** A move's steps, with pills once it has started. */
export function MoveSteps({
  move,
  view,
  several,
}: {
  readonly move: MoveView;
  readonly view: PipelineView;
  readonly several: boolean;
}) {
  const network = networkName(view.networks, move.network);
  const started = ["running", "paused", "done", "failed"].includes(move.state);
  return (
    <div className="flex flex-col gap-2">
      <Heading>
        {move.to === "production" ? "Restart order" : "What happens"}
        {several ? ` on ${network}` : ""}
      </Heading>
      <StepList
        label={`Steps on ${network}`}
        steps={move.steps}
        note={stepNote}
        {...(started ? { pill: (index: number) => stepPill(move, index) } : {})}
      />
    </div>
  );
}

/**
 * The approval of moves someone else started, or that changed after the click that started them.
 * It confirms the hash the person was shown and nothing newer: a changed action shows again first.
 */
export function ApproveForm({
  moves,
  view,
  onApproved,
}: {
  readonly moves: ReadonlyArray<MoveView>;
  readonly view: PipelineView;
  readonly onApproved: (refusal: string | null) => void;
}) {
  const ids = useId();
  const now = useNow();
  const viewer = useViewer();
  const waiting = moves.filter((move) => movePhase(move, viewer, now) === "approve");
  const actions = waiting.map((move) => move.action!);
  const [seen, setSeen] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(actions.map((action) => [action.id, action.parameterHash])),
  );
  const [typed, setTyped] = useState("");
  const [approving, setApproving] = useState(false);
  const changed = actions.filter(
    (action) => seen[action.id] !== undefined && seen[action.id] !== action.parameterHash,
  );
  const typedNeeded = actions.some(needsTypedEnvironment);
  const ready =
    actions.length > 0 &&
    changed.length === 0 &&
    (!typedNeeded || typed.trim() === "production") &&
    !approving;

  const approve = async () => {
    if (!ready) return;
    setApproving(true);
    const refusals: Array<string> = [];
    for (const action of actions) {
      if (viewerBlock(action, viewer) !== null) continue;
      const refusal = await approveAction(
        { ...action, parameterHash: seen[action.id] ?? action.parameterHash },
        { startAt: null, typedEnvironment: typed },
        confirmCalls,
      );
      if (refusal !== null) {
        refusals.push(
          actions.length > 1
            ? `${networkName(view.networks, action.network)}: ${refusal}`
            : refusal,
        );
      }
    }
    setApproving(false);
    onApproved(refusals.length === 0 ? null : refusals.join(" "));
  };

  if (actions.length === 0) return null;
  return (
    <form
      id={`${ids}-approve`}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void approve();
      }}
    >
      <p className="text-muted-foreground text-xs">
        You approve{" "}
        {actions.map((action, index) => (
          <span key={action.id}>
            {index === 0 ? "" : ", "}
            <span className="font-mono text-foreground">
              {shortHash(seen[action.id] ?? action.parameterHash)}
            </span>
            {actions.length > 1 ? ` on ${networkName(view.networks, action.network)}` : ""}
          </span>
        ))}
        . If it changes, you see it again before anything runs.
      </p>
      {changed.length === 0 ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            This changed since you opened it. It is now{" "}
            <span className="font-mono">
              {changed.map((action) => shortHash(action.parameterHash)).join(", ")}
            </span>
            .
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              setSeen((current) => ({
                ...current,
                ...Object.fromEntries(changed.map((action) => [action.id, action.parameterHash])),
              }))
            }
          >
            Show it again
          </Button>
        </div>
      )}
      {typedNeeded ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-typed`}>
            <span>
              Type <span className="font-semibold">production</span> to confirm
            </span>
          </Label>
          <Input
            id={`${ids}-typed`}
            className="max-w-60"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.currentTarget.value)}
          />
        </div>
      ) : null}
      <div>
        <Button type="submit" disabled={!ready}>
          {approving ? <Spinner /> : null}
          Approve
        </Button>
      </div>
    </form>
  );
}
