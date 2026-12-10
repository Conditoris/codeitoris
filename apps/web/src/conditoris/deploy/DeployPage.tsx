/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { NetworkOverviewView, ReleaseView, RolloutStateView } from "@conditoris/client/deploy";
import type { NetworkView } from "@conditoris/client/memory";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";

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
import { SummariesProblem } from "../summaries/SummariesProblem";
import { type BackendData, useBackendData } from "../useBackendData";
import { DEPLOY_DATA_SOURCE, deployApi } from "./deployApi";
import {
  Environments,
  Incidents,
  Releases,
  Rollbacks,
  Rollouts,
  Scheduled,
  Section,
} from "./DeployOverviewSections";
import { PendingActionRow } from "./PendingActionRow";
import { useActionsToConfirm } from "./pendingActionsStore";
import { loadNetworkOverview, loadNetworkReleases } from "./releaseContent";
import { limitsLine } from "./releaseModel";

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
        This dev build was started with VITE_DEPLOY_SAMPLE=1. Nothing here is real, and confirming
        runs nothing.
      </AlertDescription>
    </Alert>
  );
}

function NeedsYou({ network, now }: { readonly network: string; readonly now: number }) {
  const mine = useActionsToConfirm(now).filter((action) => action.network === network);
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

function productionReleases(state: RolloutStateView): string {
  const names = new Set(
    state.live.filter((slot) => slot.environment === "production").map((slot) => slot.name),
  );
  return names.size === 0 ? "no tracked release" : [...names].join(" and ");
}

const loadedOr = <T, F>(state: BackendData<T>, fallback: F): T | F =>
  state.kind === "loaded" ? state.data : fallback;

function Overview({
  state,
  overview,
  releases,
  displayName,
  children,
}: {
  readonly state: RolloutStateView;
  readonly overview: NetworkOverviewView | null;
  readonly releases: ReadonlyArray<ReleaseView>;
  readonly displayName: string;
  /** Why a part of the page is missing or old. */
  readonly children: ReactNode;
}) {
  const now = useNow();
  return (
    <WorkspacePageContainer width="wide" className="gap-7">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">
          Players on {displayName} have {productionReleases(state)}
        </h2>
        {overview === null ? null : <p className="text-sm">{limitsLine(overview)}</p>}
        <p className="text-muted-foreground text-sm">
          Read from release records and server heartbeats, never from the agent.
        </p>
      </div>
      <SampleDataNote />
      {children}
      <NeedsYou network={state.network} now={now} />
      <Rollouts rollouts={state.rollouts} />
      <Environments state={state} health={overview?.environments ?? []} now={now} />
      <Releases releases={releases} now={now} />
      <Scheduled scheduled={state.scheduled} />
      <Incidents incidents={state.incidents} now={now} />
      <Rollbacks rollbacks={state.rollbacks} now={now} />
    </WorkspacePageContainer>
  );
}

function NetworkDeploy({ network }: { readonly network: NetworkView }) {
  const { state, reload } = useBackendData(network.slug, deployApi.releaseState);
  const overview = useBackendData(network.slug, loadNetworkOverview);
  const releases = useBackendData(network.slug, loadNetworkReleases);
  useVisibleInterval(() => {
    void reload();
    void overview.reload();
    void releases.reload();
  }, REFRESH_MS);
  return (
    <ScrollArea className="min-h-0 flex-1">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <SummariesProblem state={state} what="deploy state" onRetry={() => void reload()} />
            </div>
          )}
          <Overview
            state={state.data}
            overview={loadedOr(overview.state, null)}
            releases={loadedOr(releases.state, [])}
            displayName={network.displayName}
          >
            <SummariesProblem
              state={overview.state}
              what="player counts and heartbeats"
              onRetry={() => void overview.reload()}
            />
            <SummariesProblem
              state={releases.state}
              what="releases"
              onRetry={() => void releases.reload()}
            />
          </Overview>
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
    deployable.find((candidate) => candidate.slug === search.network) ?? deployable[0] ?? null;

  return (
    <ConditorisPageShell
      area="deploy"
      title="Deploy"
      actions={
        network === null ? null : (
          <NetworkPicker
            networks={deployable}
            network={network.slug}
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
        <NetworkDeploy key={network.slug} network={network} />
      )}
    </ConditorisPageShell>
  );
}
