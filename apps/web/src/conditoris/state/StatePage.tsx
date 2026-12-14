/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PipelineView } from "@conditoris/client/pipeline";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { Dialog, DialogPopup } from "~/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { useStableCallback } from "~/hooks/useStableCallback";

import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { SampleDataNote } from "../deploy/SampleDataNote";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useBackendData } from "../useBackendData";
import { ChangeTable, type Picking } from "./ChangeTable";
import { DeployAgentPanel } from "./DeployAgentPanel";
import { openMoveGroups } from "./moves/moveModel";
import { MoveReview } from "./moves/MoveReview";
import { MoveWindow } from "./moves/MoveWindow";
import {
  countLabel,
  type MoveTarget,
  movableNetworks,
  NOTHING_PICKED,
  type OpenStage,
  ORIGIN,
  type Picked,
  pickedBundles,
  stageOf,
  togglePick,
} from "./pipelineModel";
import { pipelineApi } from "./pipelineApi";

const IDLE_REFRESH_MS = 30_000;
const MOVING_REFRESH_MS = 5_000;

const loadPipeline = () => pipelineApi.pipeline();

function Problems({ problems }: { readonly problems: ReadonlyArray<string> }) {
  if (problems.length === 0) return null;
  return (
    <ul aria-label="Problems" className="flex flex-col gap-1.5 text-sm">
      {problems.map((problem) => (
        <li key={problem} className="flex items-start gap-2">
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-warning-foreground"
          />
          {problem}
        </li>
      ))}
    </ul>
  );
}

function Tables({
  view,
  picked,
  onPick,
}: {
  readonly view: PipelineView;
  readonly picked: Picked;
  readonly onPick: (stage: OpenStage, bundle: string) => void;
}) {
  const pickReady = useStableCallback((bundle: string) => onPick("ready", bundle));
  const pickStaging = useStableCallback((bundle: string) => onPick("staging", bundle));
  if (!view.pullRequestsConnected) {
    return (
      <Empty size="compact" className="min-h-40">
        <EmptyHeader>
          <EmptyTitle>Changes unknown</EmptyTitle>
          <EmptyDescription>
            The backend isn't reading pull requests yet, so it can't say what is waiting or what
            went out.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const ready = stageOf(view, "ready");
  const staging = stageOf(view, "staging");
  const pickingOf = (stage: OpenStage, onPickHere: Picking["onPick"]): Picking | null => {
    const movable = stageOf(view, stage)
      .bundles.filter((bundle) => movableNetworks(bundle, view.networks).length > 0)
      .map((bundle) => bundle.id);
    return movable.length === 0 ? null : { movable, picked: picked[stage], onPick: onPickHere };
  };
  return (
    <div className="flex flex-wrap items-start gap-x-7 gap-y-9">
      <ChangeTable
        title="Ready for testing"
        line={countLabel(ready.changes.length)}
        changes={ready.changes}
        networks={view.networks}
        picking={pickingOf("ready", pickReady)}
      />
      <ChangeTable
        title="Staging"
        line={countLabel(staging.changes.length)}
        changes={staging.changes}
        networks={view.networks}
        picking={pickingOf("staging", pickStaging)}
      />
      <ChangeTable
        title="Production"
        line="Latest on each server"
        changes={stageOf(view, "production").changes}
        networks={view.networks}
        picking={null}
      />
    </div>
  );
}

/** A move being looked over before it starts. It lives only in the window that shows it. */
interface Review {
  readonly to: MoveTarget;
  readonly bundles: ReadonlyArray<string>;
}

function Board({ view, reload }: { readonly view: PipelineView; readonly reload: () => void }) {
  const navigate = useNavigate();
  const search: { readonly move?: string } = useSearch({ strict: false });
  const [picked, setPicked] = useState<Picked>(NOTHING_PICKED);
  const [review, setReview] = useState<Review | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const shown = review === null && search.move !== undefined ? search.move.split(",") : null;

  const show = (ids: ReadonlyArray<string> | null, because: string | null = null) => {
    setReview(null);
    setRefusal(because);
    void navigate({ to: "/state", search: ids === null ? {} : { move: ids.join(",") } });
  };
  const startReview = (next: Review) => {
    show(null);
    setReview(next);
  };
  const changed = useStableCallback(() => {
    reload();
    void usePendingActionsStore.getState().load();
  });
  // Closing the review while its move starts leaves the window closed. The move shows under Running now.
  const started = useStableCallback(
    (of: Review, ids: ReadonlyArray<string>, because: string | null) => {
      changed();
      setPicked((current) => ({
        ...current,
        [ORIGIN[of.to]]: current[ORIGIN[of.to]].filter((id) => !of.bundles.includes(id)),
      }));
      if (review === of) show(ids, because);
    },
  );

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-5 px-5 pt-6 pb-10 sm:px-6">
        <SampleDataNote />
        <Problems problems={view.problems} />
        <Tables
          view={view}
          picked={picked}
          onPick={(stage, bundle) => setPicked((current) => togglePick(current, stage, bundle))}
        />
      </div>
      <DeployAgentPanel
        view={view}
        picked={picked}
        groups={openMoveGroups(view.moves)}
        onReview={(to) =>
          startReview({
            to,
            bundles: pickedBundles(view, picked, ORIGIN[to]).map((bundle) => bundle.id),
          })
        }
        onShow={(ids) => show(ids)}
      />
      <Dialog
        open={review !== null || shown !== null}
        onOpenChange={(open) => {
          if (!open) show(null);
        }}
      >
        <DialogPopup className="max-w-xl">
          {review !== null ? (
            <MoveReview
              key={`${review.to}:${review.bundles.join(",")}`}
              view={view}
              to={review.to}
              bundles={review.bundles}
              onStarted={(ids, because) => started(review, ids, because)}
              onClose={() => show(null)}
            />
          ) : shown !== null ? (
            <MoveWindow
              key={shown.join(",")}
              view={view}
              ids={shown}
              refusal={refusal}
              onRefusal={setRefusal}
              onChanged={changed}
              onReview={startReview}
              onClose={() => show(null)}
            />
          ) : null}
        </DialogPopup>
      </Dialog>
    </div>
  );
}

/**
 * The State page: every change on every network by the stage it has reached, and the way to send it
 * to the next one. `?move=` opens the window of moves that have started.
 */
export function StatePage() {
  const { state, reload } = useBackendData(null, loadPipeline);
  const moving = state.kind === "loaded" && openMoveGroups(state.data.moves).length > 0;
  useVisibleInterval(() => void reload(), moving ? MOVING_REFRESH_MS : IDLE_REFRESH_MS);
  return (
    <ConditorisPageShell
      area="state"
      title="State"
      actions={
        <Link
          to="/state/details"
          className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
        >
          Details
        </Link>
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        {state.kind === "loaded" ? (
          <>
            {state.staleBecause === null ? null : (
              <div className="px-5 pt-4 sm:px-6">
                <SummariesProblem state={state} what="changes" onRetry={() => void reload()} />
              </div>
            )}
            <Board view={state.data} reload={() => void reload()} />
          </>
        ) : (
          <div className="px-5 pt-6 sm:px-6">
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <SummariesProblem state={state} what="changes" onRetry={() => void reload()} />
            )}
          </div>
        )}
      </ScrollArea>
    </ConditorisPageShell>
  );
}
