/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { MoveView, PipelineView } from "@conditoris/client/pipeline";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "~/components/ui/dialog";
import { Spinner } from "~/components/ui/spinner";

import { useNow } from "../../board/useNow";
import { confirmCalls } from "../../deploy/confirmCalls";
import { CopyChangelogButton } from "../../deploy/CopyChangelogButton";
import { useViewer } from "../../deploy/pendingActionsStore";
import { loadChangelog } from "../../deploy/releaseContent";
import { useVisibleInterval } from "../../devservers/useVisibleInterval";
import { messageOf, useBackendData } from "../../useBackendData";
import { BundleList } from "../BundleList";
import { pipelineApi } from "../pipelineApi";
import { type MoveTarget, networkName } from "../pipelineModel";
import { ApproveForm, MoveSteps, People } from "./MoveApproval";
import { MoveChangelog, OwnChangelog, RollbackPanel } from "./MoveDone";
import {
  bundlesOf,
  canCancel,
  canStop,
  movePhase,
  networksOf,
  windowPhase,
  windowText,
} from "./moveModel";
import { Refusal } from "./MoveParts";

const POLL_MS = 3_000;

const loadMoves = (key: string) => Promise.all(key.split(",").map((id) => pipelineApi.move(id)));

const OVER = new Set(["done", "failed", "cancelled"]);

/**
 * The window of moves that have started: who still has to approve, each step as it runs, and the
 * changelog at the end. It can close and open again at any time, since the moves run without it.
 */
export function MoveWindow({
  view,
  ids,
  refusal,
  onRefusal,
  onChanged,
  onReview,
  onClose,
}: {
  readonly view: PipelineView;
  readonly ids: ReadonlyArray<string>;
  readonly refusal: string | null;
  readonly onRefusal: (refusal: string | null) => void;
  readonly onChanged: () => void;
  readonly onReview: (review: { to: MoveTarget; bundles: ReadonlyArray<string> }) => void;
  readonly onClose: () => void;
}) {
  const now = useNow();
  const viewer = useViewer();
  const { state, reload } = useBackendData(ids.join(","), loadMoves);
  const seeded = ids.map((id) => view.moves.find((move) => move.id === id));
  const moves: ReadonlyArray<MoveView> | null =
    state.kind === "loaded"
      ? state.data
      : seeded.every((move) => move !== undefined)
        ? (seeded as ReadonlyArray<MoveView>)
        : null;
  const over = moves !== null && moves.every((move) => OVER.has(move.state));
  useVisibleInterval(() => void reload(), over ? 60_000 : POLL_MS);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the tables behind the window change once the moves end, so the page reloads them then.
  useEffect(() => {
    if (over) onChanged();
  }, [over, onChanged]);
  const [busy, setBusy] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const finished =
    moves?.length === 1 && moves[0]!.to === "production" && moves[0]!.state === "done"
      ? moves[0]!
      : null;
  const content = useBackendData(finished?.release ?? "", loadChangelog).state;

  if (moves === null) {
    return (
      <DialogHeader>
        <DialogTitle>{state.kind === "failed" ? "Couldn't read the move" : "Loading"}</DialogTitle>
        {state.kind === "failed" ? <DialogDescription>{state.message}</DialogDescription> : null}
      </DialogHeader>
    );
  }

  const phase = windowPhase(moves, viewer, now);
  const text = windowText(moves, phase, view, viewer, now);
  const to = moves[0]!.to;
  const bundleIds = bundlesOf(moves);
  const bundles = view.stages
    .flatMap((stage) => stage.bundles)
    .filter(
      (bundle, index, all) =>
        bundleIds.includes(bundle.id) && all.findIndex((other) => other.id === bundle.id) === index,
    );
  const canDeploy = networksOf(moves).every(
    (slug) => view.networks.find((network) => network.slug === slug)?.canDeploy === true,
  );
  const several = moves.length > 1;
  const copyText =
    finished !== null && content.kind === "loaded" ? (content.data?.copyText ?? null) : null;

  const settle = (because: string | null) => {
    onRefusal(because);
    onChanged();
    void reload();
  };
  const each = async (
    pick: (move: MoveView) => boolean,
    call: (move: MoveView) => Promise<unknown>,
  ) => {
    setBusy(true);
    const refusal = await Promise.all(moves.filter(pick).map(call)).then(
      () => null,
      (error: unknown) => messageOf(error),
    );
    setBusy(false);
    settle(refusal);
  };
  const again = () => onReview({ to, bundles: bundleIds });

  const footer = (() => {
    const close = (
      <Button variant="outline" onClick={onClose}>
        Close
      </Button>
    );
    if (!canDeploy) return close;
    const cancel = moves.some(canCancel) ? (
      <Button
        variant="ghost"
        className="sm:me-auto"
        disabled={busy}
        onClick={() => void each(canCancel, (move) => pipelineApi.cancel(move.id))}
      >
        {several ? "Cancel these moves" : "Cancel this move"}
      </Button>
    ) : null;
    const stop = moves.some(canStop) ? (
      <Button
        variant="destructive-outline"
        className="sm:me-auto"
        disabled={busy}
        onClick={() => void each(canStop, (move) => pipelineApi.stop(move.id))}
      >
        Stop after this step
      </Button>
    ) : null;
    switch (phase) {
      case "approve":
      case "waiting":
      case "scheduled":
        return (
          <>
            {cancel}
            {close}
          </>
        );
      case "watch":
        return (
          <>
            {cancel}
            {close}
            <Button
              disabled={busy}
              onClick={() =>
                void each(
                  (move) => move.action?.state === "watching",
                  (move) => confirmCalls.watch(move.action!.id),
                )
              }
            >
              {busy ? <Spinner /> : null}
              I'm watching, start it
            </Button>
          </>
        );
      case "running":
        return (
          <>
            {stop}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void each(
                  (move) => move.state === "running",
                  (move) => pipelineApi.pause(move.id),
                )
              }
            >
              Pause
            </Button>
            {close}
          </>
        );
      case "paused":
        return (
          <>
            {stop}
            {close}
            <Button
              disabled={busy}
              onClick={() =>
                void each(
                  (move) => move.state === "paused",
                  (move) => pipelineApi.resume(move.id),
                )
              }
            >
              {busy ? <Spinner /> : null}
              Resume
            </Button>
          </>
        );
      case "failed":
      case "stopped":
        return (
          <>
            {close}
            <Button variant="outline" onClick={again}>
              Start again
            </Button>
          </>
        );
      case "done":
        if (to === "staging") {
          return (
            <>
              {close}
              <Button onClick={() => onReview({ to: "production", bundles: bundleIds })}>
                Deploy to production
              </Button>
            </>
          );
        }
        return (
          <>
            {finished === null || rollingBack ? null : (
              <Button variant="ghost" className="sm:me-auto" onClick={() => setRollingBack(true)}>
                Roll back
              </Button>
            )}
            {close}
            {copyText === null ? null : <CopyChangelogButton text={copyText} variant="default" />}
          </>
        );
      default:
        return close;
    }
  })();

  return (
    <>
      <DialogHeader>
        <DialogTitle>{text.title}</DialogTitle>
        <DialogDescription>{text.intro}</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-5">
          {bundles.length === 0 ? null : (
            <BundleList bundles={bundles} networks={view.networks} to={networksOf(moves)} />
          )}
          {moves.map((move) => {
            const action = move.action ?? null;
            const asking =
              action !== null && (move.state === "approval" || move.state === "scheduled");
            return (
              <section
                key={move.id}
                aria-label={networkName(view.networks, move.network)}
                className="flex flex-col gap-3"
              >
                <MoveSteps move={move} view={view} several={several} />
                {asking && (action.confirmations.length > 0 || action.required >= 2) ? (
                  <People action={action} network={networkName(view.networks, move.network)} />
                ) : null}
                {move.attention != null && movePhase(move, viewer, now) !== phase ? (
                  <p className="text-muted-foreground text-sm">{move.attention}</p>
                ) : null}
              </section>
            );
          })}
          {phase === "approve" && canDeploy ? (
            <ApproveForm moves={moves} view={view} onApproved={settle} />
          ) : null}
          <Refusal text={refusal} />
          {several && phase === "done"
            ? moves.map((move) =>
                move.to === "production" && move.release != null ? (
                  <OwnChangelog
                    key={move.id}
                    release={move.release}
                    title={`Changelog for ${networkName(view.networks, move.network)}`}
                  />
                ) : null,
              )
            : null}
          {finished === null ? null : rollingBack ? (
            <RollbackPanel move={finished} onCancel={() => setRollingBack(false)} />
          ) : (
            <MoveChangelog state={content} copyIsMain={copyText !== null} />
          )}
        </div>
      </DialogPanel>
      <DialogFooter>{footer}</DialogFooter>
    </>
  );
}
