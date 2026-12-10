/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  ClassificationView,
  PromotionSetView,
  ReleaseSignalView,
} from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { ensureLocalApi } from "~/localApi";

import { useNow } from "../board/useNow";
import { whenLabel } from "../state/statePresentation";
import { StatusPill } from "../StatusPill";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { deployApi } from "./deployApi";
import { readingText } from "./deployModel";
import { Section } from "./DeployOverviewSections";
import {
  loadCanDeploy,
  loadPromotion,
  loadReleaseContent,
  loadSignal,
  releaseKey,
  signalKey,
} from "./releaseContent";
import { SIGNAL_PILL, sentryOrigin, signalCounts } from "./releaseModel";

const confirmersLabel = (classification: ClassificationView) =>
  `${classification.verdict === "large" ? "Bigger change" : "Small change"}, ${
    classification.confirmersRequired >= 2 ? "two confirmers" : "one confirmer"
  } for production`;

function Reasons({ classification }: { readonly classification: ClassificationView }) {
  const text =
    classification.agentReasons.length === 0
      ? (classification.agentProblem ?? "")
      : readingText(classification.agentReasons);
  if (text === "") return null;
  return <p className="whitespace-pre-wrap break-words text-muted-foreground text-sm">{text}</p>;
}

/**
 * The release's classification, and for a deployer a fresh run to accept. A fresh run changes
 * nothing until a deployer accepts it.
 */
function Classification({
  network,
  releaseId,
}: {
  readonly network: string;
  readonly releaseId: string;
}) {
  const { state, reload } = useBackendData(releaseKey(network, releaseId), loadReleaseContent);
  const { state: canDeploy } = useBackendData(network, loadCanDeploy);
  const { pending, run, errorFor } = useAction<"classify" | "accept">();
  const deployer = canDeploy.kind === "loaded" && canDeploy.data;
  if (state.kind === "loading") return null;
  if (state.kind === "failed") {
    return (
      <Section id="release-classification" title="Classification">
        <SummariesProblem state={state} what="classification" onRetry={() => void reload()} />
      </Section>
    );
  }
  const current = state.data.classification;
  const proposed = deployer ? state.data.pendingClassification : null;
  const after = (call: () => Promise<unknown>, name: "classify" | "accept") =>
    void run(name, call).then((result) => {
      if (result !== null) void reload();
    });

  return (
    <Section id="release-classification" title="Classification">
      {current == null ? (
        <p className="text-muted-foreground text-sm">Not classified yet.</p>
      ) : (
        <p className="text-sm">{confirmersLabel(current)}.</p>
      )}
      {proposed == null ? null : (
        <div
          role="group"
          aria-label="Proposed revision"
          className="flex flex-col gap-2 border-l-2 pl-3"
        >
          <p className="font-medium text-sm">Proposed revision, accept?</p>
          <p className="text-sm">
            {confirmersLabel(proposed)}. Accepting sets the confirmers of deploys proposed from now
            on. Deploys already proposed keep theirs.
          </p>
          <Reasons classification={proposed} />
          <div>
            <Button
              type="button"
              size="sm"
              disabled={pending !== null}
              onClick={() => after(() => deployApi.acceptClassification(releaseId), "accept")}
            >
              Accept
            </Button>
          </div>
        </div>
      )}
      {deployer && proposed == null ? (
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending !== null}
            onClick={() => after(() => deployApi.reclassify(releaseId), "classify")}
          >
            Classify again
          </Button>
        </div>
      ) : null}
      {[errorFor("classify"), errorFor("accept")].map((error) =>
        error === null ? null : (
          <p key={error} role="alert" className="text-destructive-foreground text-sm">
            {error}
          </p>
        ),
      )}
    </Section>
  );
}

function OpenSentry({ sentryUrl }: { readonly sentryUrl: string | undefined | null }) {
  const [failed, setFailed] = useState(false);
  const origin = sentryOrigin(sentryUrl);
  if (origin === null) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant="link"
        size="xs"
        onClick={() => {
          setFailed(false);
          ensureLocalApi()
            .shell.openExternal(origin)
            .catch(() => setFailed(true));
        }}
      >
        Open Sentry
      </Button>
      {failed ? (
        <span role="alert" className="text-destructive-foreground text-xs">
          Couldn't open Sentry.
        </span>
      ) : null}
    </span>
  );
}

function SignalBody({ signal }: { readonly signal: ReleaseSignalView }) {
  const now = useNow();
  const pill = SIGNAL_PILL[signal.verdict];
  const counts = signalCounts(signal);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <StatusPill
          tone={pill.tone}
          glyph={signal.verdict === "clear" ? "done" : "attention"}
          label={pill.label}
          title="From Sentry"
        />
        {counts === null ? null : <span className="text-muted-foreground">{counts}</span>}
        <OpenSentry sentryUrl={signal.sentryUrl} />
      </p>
      {signal.reason == null ? null : <p className="text-muted-foreground">{signal.reason}</p>}
      {signal.lines.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {signal.lines.map((line) => (
            <li key={line} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-xs">
        Since {whenLabel(signal.since, now)}
        {signal.readAt == null ? "" : `, read ${whenLabel(signal.readAt, now)}`}
        {signal.incident == null ? "" : `. Incident ${signal.incident}`}
      </p>
    </div>
  );
}

function EnvironmentSignal({
  releaseId,
  environment,
}: {
  readonly releaseId: string;
  readonly environment: "staging" | "production";
}) {
  const { state, reload } = useBackendData(signalKey(releaseId, environment), loadSignal);
  return (
    <div className="flex flex-col gap-1">
      <h4 className="font-medium text-sm capitalize">{environment}</h4>
      {state.kind === "loading" ? null : state.kind === "failed" ? (
        <SummariesProblem state={state} what="error signal" onRetry={() => void reload()} />
      ) : state.data === null ? (
        <p className="text-muted-foreground text-sm">Not on {environment} yet.</p>
      ) : (
        <SignalBody signal={state.data} />
      )}
    </div>
  );
}

function Signals({ releaseId }: { readonly releaseId: string }) {
  return (
    <Section id="release-signal" title="Errors since it went out">
      <div className="flex flex-col gap-4">
        <EnvironmentSignal releaseId={releaseId} environment="staging" />
        <EnvironmentSignal releaseId={releaseId} environment="production" />
      </div>
    </Section>
  );
}

function PromotionBody({ promotion }: { readonly promotion: PromotionSetView }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        {promotion.steps.length === 1 ? "1 repo" : `${promotion.steps.length} repos`},{" "}
        {promotion.state}
      </p>
      {promotion.failure == null ? null : (
        <p className="text-destructive-foreground">
          {promotion.failure.repo}: {promotion.failure.reason} {promotion.failure.next}
        </p>
      )}
      {promotion.blockers.map((blocker) => (
        <p key={blocker} className="text-muted-foreground">
          {blocker}
        </p>
      ))}
      {promotion.pulls.length === 0 ? null : (
        <ul aria-label="Pull requests" className="flex flex-col gap-1">
          {promotion.pulls.map((pull) => (
            <li key={`${pull.repo}#${pull.number}`} className="break-words">
              <span className="text-muted-foreground">
                {pull.repo}#{pull.number}
              </span>{" "}
              {pull.title}
            </li>
          ))}
        </ul>
      )}
      {promotion.morePulls === 0 ? null : (
        <p className="text-muted-foreground">And {promotion.morePulls} more.</p>
      )}
      {promotion.actionId == null ? null : (
        <Link
          to="/deploy/actions/$actionId"
          params={{ actionId: promotion.actionId }}
          className="text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground"
        >
          Open the promotion's action
        </Link>
      )}
    </div>
  );
}

function Promotion({ releaseId }: { readonly releaseId: string }) {
  const { state, reload } = useBackendData(releaseId, loadPromotion);
  if (state.kind === "loading") return null;
  if (state.kind === "loaded" && state.data === null) return null;
  return (
    <Section id="release-promotion" title="Promotion">
      {state.kind === "failed" ? (
        <SummariesProblem state={state} what="promotion" onRetry={() => void reload()} />
      ) : state.data === null ? null : (
        <PromotionBody promotion={state.data} />
      )}
    </Section>
  );
}

/** What the backend knows about a release beside its changelog, read by the release's id. */
export function ReleaseChecks({
  network,
  releaseId,
}: {
  readonly network: string;
  readonly releaseId: string;
}) {
  return (
    <>
      <Classification network={network} releaseId={releaseId} />
      <Signals releaseId={releaseId} />
      <Promotion releaseId={releaseId} />
    </>
  );
}
