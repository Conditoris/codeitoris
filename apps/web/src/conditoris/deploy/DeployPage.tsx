/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { DeployOverview } from "@conditoris/client/deploy";
import type { NetworkView } from "@conditoris/client/memory";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { holds, loadMemberAccess } from "../memberAccess";
import { whenLabel } from "../state/statePresentation";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useBackendData } from "../useBackendData";
import { DEPLOY_DATA_SOURCE, deployApi } from "./deployApi";
import { needsYou } from "./deployModel";
import {
  Environments,
  Incidents,
  Promotion,
  Releases,
  Rollbacks,
  Rollouts,
  Scheduled,
  Section,
} from "./DeployOverviewSections";
import { PendingActionRow } from "./PendingActionRow";
import { usePendingActionsStore } from "./pendingActionsStore";

// The backend reconciles every 30 seconds, so a faster poll would show nothing new.
const REFRESH_MS = 30_000;

/** The networks where the member holds `deploy`. Only those get a Deploy tab. */
const loadDeployNetworks = () =>
  loadMemberAccess().then(({ access, networks }) =>
    networks.filter((network) => holds(access, "deploy", network.slug)),
  );

export function SampleDataNote() {
  if (DEPLOY_DATA_SOURCE !== "sample") return null;
  return (
    <Alert variant="info">
      <AlertTitle>Sample data</AlertTitle>
      <AlertDescription>
        The backend's deploy routes aren't live yet. Nothing here is real, and confirming runs
        nothing.
      </AlertDescription>
    </Alert>
  );
}

function PlayersLine({ overview }: { readonly overview: DeployOverview }) {
  const above = overview.playersOnline > overview.playerThreshold;
  const warn = above || overview.inPeakHours;
  return (
    <p className="flex items-center gap-2 text-sm">
      {warn ? (
        <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning-foreground" />
      ) : null}
      <span>
        {overview.playersOnline} players online, {above ? "above" : "under"} the threshold of{" "}
        {overview.playerThreshold}.{overview.inPeakHours ? " It's peak hours." : ""}
        {warn ? " Production deploys now get a warning and an offer to schedule." : ""}
      </span>
    </p>
  );
}

function NeedsYou({ network, now }: { readonly network: string; readonly now: number }) {
  const actions = usePendingActionsStore((state) => state.actions);
  const mine = needsYou(actions ?? [], now).filter((action) => action.network === network);
  if (mine.length === 0) return null;
  return (
    <Section id="deploy-needs-you" title="Needs you" count={mine.length}>
      <ul className="flex flex-col">
        {mine.map((action) => (
          <li key={action.id}>
            <PendingActionRow action={action} now={now} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Overview({ overview }: { readonly overview: DeployOverview }) {
  const now = useNow();
  const production = overview.environments.find((env) => env.environment === "production");
  return (
    <WorkspacePageContainer width="wide" className="gap-7">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">
          Players on {overview.displayName} have {production?.release ?? "no tracked release"}
        </h2>
        <p className="text-muted-foreground text-sm">
          Read from release records and server heartbeats, never from the agent. Checked{" "}
          {whenLabel(overview.checkedAt, now)}.
        </p>
      </div>
      <SampleDataNote />
      <PlayersLine overview={overview} />
      <NeedsYou network={overview.network} now={now} />
      <Rollouts rollouts={overview.rollouts} />
      <Environments overview={overview} now={now} />
      <Promotion overview={overview} />
      <Scheduled scheduled={overview.scheduled} now={now} />
      <Incidents incidents={overview.incidents} sentryBaseUrl={overview.sentryBaseUrl} now={now} />
      <Releases releases={overview.releases} sentry={overview.sentry} />
      <Rollbacks overview={overview} now={now} />
    </WorkspacePageContainer>
  );
}

function NetworkDeploy({ network }: { readonly network: string }) {
  const { state, reload } = useBackendData(network, deployApi.overview);
  useVisibleInterval(() => void reload(), REFRESH_MS);
  return (
    <ScrollArea className="min-h-0 flex-1">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <SummariesProblem state={state} what="deploy state" onRetry={() => void reload()} />
            </div>
          )}
          <Overview overview={state.data} />
        </>
      ) : (
        <WorkspacePageContainer width="wide">
          {state.kind === "loading" ? (
            <LoadingRows />
          ) : (
            <SummariesProblem state={state} what="deploy state" onRetry={() => void reload()} />
          )}
        </WorkspacePageContainer>
      )}
    </ScrollArea>
  );
}

function NetworkPicker({
  networks,
  network,
  onPick,
}: {
  readonly networks: ReadonlyArray<NetworkView>;
  readonly network: string;
  readonly onPick: (network: string) => void;
}) {
  return (
    <Select
      value={network}
      onValueChange={(value) => {
        if (value !== null && value !== network) onPick(value);
      }}
    >
      <SelectTrigger aria-label="Network" size="sm" className="w-auto min-w-40">
        <SelectValue>
          {networks.find((candidate) => candidate.slug === network)?.displayName ?? network}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {networks.map((candidate) => (
          <SelectItem key={candidate.slug} value={candidate.slug}>
            {candidate.displayName}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** The Deploy tab: what runs where, what waits, and what needs a confirmation. See plan 7.8. */
export function DeployPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const { state: networks, reload } = useBackendData(null, loadDeployNetworks);
  const deployable = networks.kind === "loaded" ? networks.data : [];
  const network =
    deployable.find((candidate) => candidate.slug === search.network)?.slug ??
    deployable[0]?.slug ??
    null;

  return (
    <ConditorisPageShell
      area="deploy"
      title="Deploy"
      actions={
        network === null ? null : (
          <NetworkPicker
            networks={deployable}
            network={network}
            onPick={(next) => void navigate({ to: "/deploy", search: { network: next } })}
          />
        )
      }
    >
      {networks.kind === "failed" ? (
        <WorkspacePageContainer width="wide">
          <LoadProblem state={networks} what="your networks" onRetry={() => void reload()} />
        </WorkspacePageContainer>
      ) : networks.kind === "loading" ? (
        <WorkspacePageContainer width="wide">
          <LoadingRows />
        </WorkspacePageContainer>
      ) : network === null ? (
        <WorkspacePageContainer width="wide">
          <Empty size="compact" className="min-h-40">
            <EmptyHeader>
              <EmptyTitle>No network to deploy</EmptyTitle>
              <EmptyDescription>
                This page is for members with the deploy permission on a network. Ask a network
                admin if you need it.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </WorkspacePageContainer>
      ) : (
        <NetworkDeploy key={network} network={network} />
      )}
    </ConditorisPageShell>
  );
}
