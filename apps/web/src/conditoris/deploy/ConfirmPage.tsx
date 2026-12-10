/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { CodeitorisApiError } from "../codeitorisApi";
import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { whenLabel } from "../state/statePresentation";
import { StatusPill } from "../StatusPill";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { messageOf, useBackendData } from "../useBackendData";
import { FrozenParameters, ReleaseReading, Requirement } from "./ConfirmDetails";
import { type ConfirmCalls, ConfirmForm } from "./ConfirmForm";
import { deployApi } from "./deployApi";
import {
  accessBlock,
  actionPill,
  isExpired,
  KIND_LABEL,
  releaseOf,
  takesConfirmation,
  timeLeft,
  viewerBlock,
  type Viewer,
} from "./deployModel";
import { SampleDataNote } from "./DeployPage";
import { usePendingActionsStore, useViewer } from "./pendingActionsStore";
import { loadAction } from "./releaseContent";

const isApiError = Schema.is(CodeitorisApiError);

/** A 403 means the member lost `deploy`, so the tab and banner must catch up. */
function recheckOnForbidden(error: unknown): never {
  if (isApiError(error) && error.status === 403) {
    void usePendingActionsStore.getState().recheckDeployer();
  }
  throw error;
}

const calls: ConfirmCalls = {
  confirm: (id, request) => deployApi.confirm(id, request).catch(recheckOnForbidden),
  schedule: (id, startAt) => deployApi.schedule(id, startAt).catch(recheckOnForbidden),
};

type Settle = (refusal: string | null) => void;

function WatchButton({ action, onSettled }: { action: PendingActionView; onSettled: Settle }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      className="self-start"
      disabled={pending}
      onClick={() => {
        setPending(true);
        deployApi
          .watch(action.id)
          .catch(recheckOnForbidden)
          .then(
            () => onSettled(null),
            (error: unknown) => onSettled(messageOf(error)),
          )
          .finally(() => setPending(false));
      }}
    >
      I'm watching, start it
    </Button>
  );
}

const confirmerName = (action: PendingActionView, viewerId: string | null) => {
  const first = action.confirmations[0];
  if (first === undefined) return "Someone";
  return first.memberId === viewerId ? "You" : first.memberName;
};

/** Where the action stands, in one or two plain lines. */
function StateLine({
  action,
  now,
  viewer,
  onSettled,
}: {
  readonly action: PendingActionView;
  readonly now: number;
  readonly viewer: Viewer;
  readonly onSettled: Settle;
}) {
  const viewerId = viewer.id;
  const watchBlock = accessBlock(action, viewer);
  if (isExpired(action, now)) {
    return (
      <p className="text-sm">
        This action expired {whenLabel(action.expiresAt, now)} before enough people confirmed it.
        Nothing ran. Ask the agent to propose it again.
      </p>
    );
  }
  const outcome = action.outcome == null ? "" : ` ${action.outcome}`;
  switch (action.state) {
    case "pending":
      return action.confirmations.length === 0 ? (
        <p className="text-sm">
          Proposed by {action.proposer.memberName}. {timeLeft(action.expiresAt, now)} to confirm.
          {action.startAt == null
            ? ""
            : ` Once confirmed it waits until ${whenLabel(action.startAt, now)}.`}
        </p>
      ) : (
        <p className="text-sm">
          {confirmerName(action, viewerId)} confirmed first,{" "}
          {whenLabel(action.confirmations[0]!.at, now)}. {timeLeft(action.expiresAt, now)} for a
          second person with deploy on {action.network} to confirm.
        </p>
      );
    case "scheduled":
      return (
        <p className="text-sm">
          Scheduled for {action.startAt == null ? "later" : whenLabel(action.startAt, now)}. At that
          time it waits for someone with deploy to say they're watching, then checks everything
          again before it starts.
        </p>
      );
    case "watching":
      return (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            Its start time came. It starts once someone with deploy says they're watching, and only
            if every check still passes.
          </p>
          {watchBlock === null ? (
            <WatchButton action={action} onSettled={onSettled} />
          ) : (
            <p className="text-sm">{watchBlock}</p>
          )}
        </div>
      );
    case "ready":
      return <p className="text-sm">Confirmed. It's starting.</p>;
    case "executed":
      return <p className="text-sm">Started.{outcome}</p>;
    case "failed":
      return <p className="text-sm">It failed to start.{outcome}</p>;
    case "rejected":
      return <p className="text-sm">Rejected. Nothing ran.{outcome}</p>;
    case "stopped":
      return <p className="text-sm">It didn't start.{outcome} Nothing ran.</p>;
    case "lapsed":
      return (
        <p className="text-sm">
          Nobody said they were watching in time, so it didn't start. Nothing ran.
        </p>
      );
    case "expired":
      return null;
  }
}

function ConfirmScreen({
  action,
  refusal,
  onSettled,
}: {
  readonly action: PendingActionView;
  readonly refusal: string | null;
  readonly onSettled: Settle;
}) {
  const now = useNow();
  const viewer = useViewer();
  const release = releaseOf(action);
  const blocked = viewerBlock(action, viewer);
  return (
    <WorkspacePageContainer className="gap-6">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-xl">{action.summary}</h2>
          <StatusPill {...actionPill(action, now)} />
        </div>
        <p className="text-muted-foreground text-sm">
          {KIND_LABEL[action.kind]} on {action.network}, {action.environment}. Proposed{" "}
          {whenLabel(action.createdAt, now)}.
        </p>
      </div>
      <SampleDataNote />
      <StateLine action={action} now={now} viewer={viewer} onSettled={onSettled} />
      {refusal === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {refusal}
        </p>
      )}
      <FrozenParameters action={action} />
      <Requirement action={action} />
      {release === null ? null : <ReleaseReading network={action.network} release={release} />}
      {action.state === "pending" && !isExpired(action, now) && blocked !== null ? (
        <p className="border-t pt-5 text-sm">{blocked}</p>
      ) : takesConfirmation(action, now) ? (
        <ConfirmForm action={action} now={now} calls={calls} onSettled={onSettled} />
      ) : null}
    </WorkspacePageContainer>
  );
}

// A second confirmer elsewhere changes the action, and it expires within minutes.
const ACTION_POLL_MS = 15_000;

/**
 * The confirm screen for one pending action, built from the backend's record of it. A page of its
 * own, opened from the banner, the inbox or Deploy, so nothing pops up over other work.
 */
export function ConfirmPage({ actionId }: { readonly actionId: string }) {
  const { state, reload } = useBackendData(actionId, loadAction);
  const [refusal, setRefusal] = useState<string | null>(null);
  useVisibleInterval(() => void reload(), ACTION_POLL_MS);
  // A refusal often means the action moved on, so the screen shows it as it stands now.
  const settled: Settle = (message) => {
    setRefusal(message);
    void reload();
    void usePendingActionsStore.getState().load();
  };
  return (
    <ConditorisPageShell
      area="deploy"
      title="Confirm"
      actions={
        <Link
          to="/deploy"
          className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
        >
          Back to Deploy
        </Link>
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        {state.kind === "loaded" ? (
          <>
            {state.staleBecause === null ? null : (
              <div className="px-5 pt-4 sm:px-6">
                <SummariesProblem state={state} what="this action" onRetry={() => void reload()} />
              </div>
            )}
            <ConfirmScreen
              key={`${state.data.id}:${state.data.parameterHash}`}
              action={state.data}
              refusal={refusal}
              onSettled={settled}
            />
          </>
        ) : (
          <WorkspacePageContainer>
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <SummariesProblem state={state} what="this action" onRetry={() => void reload()} />
            )}
          </WorkspacePageContainer>
        )}
      </ScrollArea>
    </ConditorisPageShell>
  );
}
