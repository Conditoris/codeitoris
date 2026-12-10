/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingAction } from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { whenLabel } from "../state/statePresentation";
import { StatusPill } from "../StatusPill";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useAction } from "../useAction";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { useBackendData } from "../useBackendData";
import { CodeitorisApiError } from "../codeitorisApi";
import { AgentReading, FrozenParameters, Requirement } from "./ConfirmDetails";
import { ConfirmForm } from "./ConfirmForm";
import { deployApi } from "./deployApi";
import {
  actionPill,
  failedCheckLine,
  isExpired,
  KIND_LABEL,
  timeLeft,
  viewerBlock,
} from "./deployModel";
import { SampleDataNote } from "./DeployPage";
import { usePendingActionsStore } from "./pendingActionsStore";

function AskAgainButton({ action }: { readonly action: PendingAction }) {
  const { pending, run, errorFor } = useAction<"ask">();
  const [asked, setAsked] = useState(false);
  if (asked) {
    return (
      <p role="status" className="text-sm">
        Asked. The agent's new proposal shows in your inbox.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        className="self-start"
        variant="outline"
        disabled={pending !== null}
        onClick={() => {
          void run("ask", () => deployApi.askAgentAgain(action.id)).then((result) => {
            if (result !== null) setAsked(true);
          });
        }}
      >
        Ask the agent again
      </Button>
      {errorFor("ask") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {errorFor("ask")}
        </p>
      )}
    </div>
  );
}

/** Where the action stands, in one or two plain lines. */
function StateLine({ action, now }: { readonly action: PendingAction; readonly now: number }) {
  if (isExpired(action, now)) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm">
          This action expired {whenLabel(action.expiresAt, now)} before enough people confirmed it.
          Nothing ran.
        </p>
        <AskAgainButton action={action} />
      </div>
    );
  }
  const first = action.confirmations[0];
  switch (action.state) {
    case "OPEN":
      return (
        <p className="text-sm">
          Proposed by {action.proposer}. {timeLeft(action.expiresAt, now)} to confirm.
        </p>
      );
    case "WAITING_SECOND":
      return (
        <p className="text-sm">
          {first?.mine === true ? "You" : (first?.member ?? "Someone")} confirmed first,{" "}
          {whenLabel(first?.at ?? action.createdAt, now)}. {timeLeft(action.expiresAt, now)} for a
          second person with deploy on {action.network} to confirm.
        </p>
      );
    case "SCHEDULED":
      return (
        <p className="text-sm">
          Scheduled for {action.startAt == null ? "later" : whenLabel(action.startAt, now)}. At that
          time it waits for someone with deploy to say they're watching, then checks everything
          again before it starts.
        </p>
      );
    case "DID_NOT_START":
      return (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            {action.failedCheck == null ? "It didn't start." : failedCheckLine(action.failedCheck)}{" "}
            Nothing ran.
          </p>
          <AskAgainButton action={action} />
        </div>
      );
    case "EXECUTED":
      return (
        <p className="text-sm">
          {action.outcome?.result === "Failed"
            ? `It failed to start. ${action.outcome.note}`
            : `Started. ${action.outcome?.note ?? ""}`}
        </p>
      );
    case "CANCELLED":
      return <p className="text-sm">Cancelled. Nothing ran.</p>;
    case "EXPIRED":
      return null;
  }
}

const isApiError = Schema.is(CodeitorisApiError);

/** A 403 means the member lost `deploy`, so the tab and banner must catch up. */
function recheckOnForbidden(error: unknown): never {
  if (isApiError(error) && error.status === 403) {
    void usePendingActionsStore.getState().recheckDeployer();
  }
  throw error;
}

function canConfirm(action: PendingAction, now: number) {
  if (isExpired(action, now)) return false;
  if (action.state === "OPEN") return true;
  return action.state === "WAITING_SECOND" && !action.confirmations.some((c) => c.mine);
}

function ConfirmScreen({
  action,
  onChanged,
}: {
  readonly action: PendingAction;
  readonly onChanged: () => void;
}) {
  const now = useNow();
  return (
    <WorkspacePageContainer className="gap-6">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-xl">{action.title}</h2>
          <StatusPill {...actionPill(action, now)} />
        </div>
        <p className="text-muted-foreground text-sm">
          {KIND_LABEL[action.kind]} on {action.network}, {action.environment}. Proposed{" "}
          {whenLabel(action.createdAt, now)}.
        </p>
      </div>
      <SampleDataNote />
      <StateLine action={action} now={now} />
      <FrozenParameters action={action} />
      <Requirement action={action} />
      {action.classification == null ? null : (
        <AgentReading classification={action.classification} />
      )}
      {!canConfirm(action, now) ? null : viewerBlock(action) !== null ? (
        <p className="border-t pt-5 text-sm">{viewerBlock(action)}</p>
      ) : (
        <ConfirmForm
          action={action}
          now={now}
          onDone={onChanged}
          confirm={(request) => deployApi.confirm(action.id, request).catch(recheckOnForbidden)}
          askSecond={() => deployApi.askSecondConfirmer(action.id).catch(recheckOnForbidden)}
        />
      )}
    </WorkspacePageContainer>
  );
}

const refreshInbox = () => void usePendingActionsStore.getState().load();

// A second confirmer elsewhere changes the action, and it expires within minutes.
const ACTION_POLL_MS = 15_000;

/**
 * The confirm screen for one pending action, built from the backend's record of it. A page of its
 * own, opened from the banner, the inbox or Deploy, so nothing pops up over other work.
 */
export function ConfirmPage({ actionId }: { readonly actionId: string }) {
  const { state, reload } = useBackendData(actionId, deployApi.action);
  useVisibleInterval(() => void reload(), ACTION_POLL_MS);
  const changed = () => {
    void reload();
    refreshInbox();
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
          <ConfirmScreen
            key={`${state.data.id}:${state.data.parameterHash}`}
            action={state.data}
            onChanged={changed}
          />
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
