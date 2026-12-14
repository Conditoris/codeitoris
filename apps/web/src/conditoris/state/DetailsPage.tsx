/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { NetworkView } from "@conditoris/client/memory";
import type {
  LiveGroupView,
  MergedPull,
  StateEventView,
  StateView,
} from "@conditoris/client/state";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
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
import { cn } from "~/lib/utils";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { deployApi } from "../deploy/deployApi";
import {
  Environments,
  Incidents,
  Releases,
  Rollbacks,
  Rollouts,
  Scheduled,
} from "../deploy/DeployOverviewSections";
import { loadCanDeploy, loadNetworkOverview, loadNetworkReleases } from "../deploy/releaseContent";
import { limitsLine } from "../deploy/releaseModel";
import { SampleDataNote } from "../deploy/SampleDataNote";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { loadMemberAccess } from "../memberAccess";
import { SummariesProblem } from "../summaries/SummariesProblem";
import { useBackendData } from "../useBackendData";
import { SHARED_CODE, stateApi } from "./stateApi";
import {
  headline,
  lastChange,
  learningOf,
  reportingLabel,
  shortCommit,
  stagingDifferences,
  versionsOf,
  whenLabel,
} from "./statePresentation";

// Briefs rebuild at most every 30 seconds, so a faster poll would show nothing new.
const REFRESH_MS = 30_000;
const SHARED_CODE_LABEL = "Shared code";

const loadNetworks = () => loadMemberAccess().then((member) => member.networks);

function Section({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex items-center gap-2 font-semibold text-sm">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Placeholder({ children }: { readonly children: ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}

function Stat({ value, label, warn = false }: { value: string; label: string; warn?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={cn("font-semibold text-2xl", warn && "text-warning-foreground")}>
        {value}
      </span>
      <span className="text-muted-foreground text-sm">{label}</span>
    </div>
  );
}

function Stats({ view, now }: { readonly view: StateView; readonly now: number }) {
  const changed = lastChange(view);
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
      <Stat
        value={reportingLabel(view.gamemodesRunning, view.gamemodes)}
        label="gamemodes running"
        warn={view.gamemodesRunning < view.gamemodes}
      />
      <Stat
        value={reportingLabel(view.serversReporting, view.servers)}
        label="servers reporting"
        warn={view.serversReporting < view.servers}
      />
      {changed === null ? (
        <Stat
          value={view.lastHeardAt == null ? "None yet" : whenLabel(view.lastHeardAt, now)}
          label="last heartbeat"
        />
      ) : (
        <Stat
          value={whenLabel(changed.since!, now)}
          label={`last version change, ${changed.name}`}
        />
      )}
    </div>
  );
}

function Problems({ problems }: { readonly problems: ReadonlyArray<string> }) {
  if (problems.length === 0) return null;
  return (
    <Section
      id="state-problems"
      title={
        <>
          Needs attention <Badge variant="warning">{problems.length}</Badge>
        </>
      }
    >
      <ul className="border-b">
        {problems.map((problem) => (
          <li key={problem} className="flex items-start gap-3 border-t py-3 text-sm">
            <TriangleAlertIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning-foreground"
            />
            {problem}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const GROUP_COLUMNS = "grid grid-cols-[8rem_minmax(0,1fr)_7.5rem_5rem] gap-3";

function GroupRow({ group, now }: { readonly group: LiveGroupView; readonly now: number }) {
  const silent = group.servers.filter((server) => server.silent).map((server) => server.name);
  return (
    <li className={cn(GROUP_COLUMNS, "items-center border-b py-2.5 text-sm")}>
      <span className="truncate font-medium">{group.name}</span>
      <span className="flex min-w-0 flex-col">
        {group.mixed ? (
          <>
            <span>
              <Badge variant="warning">Mixed versions</Badge>
            </span>
            <span className="truncate font-mono text-muted-foreground text-xs">
              {versionsOf(group).join(", ")}
            </span>
          </>
        ) : group.commit == null ? (
          <span className="text-muted-foreground">Not reporting</span>
        ) : (
          <>
            <span className="truncate">{group.commitMessage}</span>
            <span className="font-mono text-muted-foreground text-xs">
              {shortCommit(group.commit)}
            </span>
          </>
        )}
      </span>
      <span className="text-muted-foreground">
        {group.since == null ? "" : whenLabel(group.since, now)}
      </span>
      <span className="flex flex-col">
        <span className={cn(group.reporting < group.known && "text-warning-foreground")}>
          {reportingLabel(group.reporting, group.known)}
        </span>
        {silent.length === 0 ? null : (
          <span className="truncate text-muted-foreground text-xs">{silent.join(", ")} silent</span>
        )}
      </span>
    </li>
  );
}

function GroupTable({
  label,
  groups,
  now,
}: {
  readonly label: string;
  readonly groups: ReadonlyArray<LiveGroupView>;
  readonly now: number;
}) {
  return (
    <div className="flex flex-col">
      <div
        aria-hidden="true"
        className={cn(GROUP_COLUMNS, "border-b pb-1.5 font-medium text-muted-foreground text-xs")}
      >
        <span>Gamemode</span>
        <span>Version</span>
        <span>Since</span>
        <span>Servers</span>
      </div>
      <ul aria-label={label}>
        {groups.map((group) => (
          <GroupRow key={group.name} group={group} now={now} />
        ))}
      </ul>
    </div>
  );
}

function Running({ view, now }: { readonly view: StateView; readonly now: number }) {
  if (!view.listening) {
    return (
      <Section id="state-running" title="What's running">
        <Empty size="compact" className="min-h-32">
          <EmptyHeader>
            <EmptyTitle>No live versions</EmptyTitle>
            <EmptyDescription>
              Live versions appear once the heartbeat listener is configured. Until then agents are
              told that what runs on production is unknown.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Section>
    );
  }
  const staging = stagingDifferences(view);
  return (
    <Section id="state-running" title="What's running">
      {view.production.length === 0 ? (
        <Placeholder>
          No production server has sent a heartbeat since the backend started.
        </Placeholder>
      ) : (
        <GroupTable label="Production" groups={view.production} now={now} />
      )}
      {view.staging.length === 0 ? null : staging.length === 0 ? (
        <Placeholder>Staging runs the same as production.</Placeholder>
      ) : (
        <>
          <h4 className="mt-3 font-medium text-muted-foreground text-xs">
            On staging, where it differs from production
          </h4>
          <GroupTable label="Staging" groups={staging} now={now} />
        </>
      )}
    </Section>
  );
}

function HeldDevServers({ held }: { readonly held: ReadonlyArray<string> }) {
  if (held.length === 0) return null;
  return (
    <Section
      id="state-devservers"
      title={
        <>
          Dev servers in use <Badge variant="secondary">{held.length}</Badge>
        </>
      }
    >
      <ul aria-label="Dev servers in use" className="flex flex-col gap-1 text-sm">
        {held.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Link
        to="/dev-servers"
        className="self-start text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground"
      >
        Open dev servers
      </Link>
    </Section>
  );
}

function PullLine({ pull }: { readonly pull: MergedPull }) {
  return (
    <span>
      {pull.repo} #{pull.number} {pull.title}
    </span>
  );
}

function LearningLink({ event }: { readonly event: StateEventView }) {
  const id = learningOf(event);
  if (id === null) return null;
  return (
    <Link
      to="/learnings"
      search={{ learning: id }}
      className="text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground"
    >
      Open learning
    </Link>
  );
}

function Recently({ view, now }: { readonly view: StateView; readonly now: number }) {
  const rows = [
    ...view.recent.map((event) => ({
      key: `event:${event.id}`,
      at: event.at,
      body: (
        <span className="flex min-w-0 flex-col">
          <span>
            {event.text} <LearningLink event={event} />
          </span>
          {event.why == null || event.why === event.text ? null : (
            <span className="text-muted-foreground text-xs">{event.why}</span>
          )}
        </span>
      ),
    })),
    ...view.merged.map((pull) => ({
      key: `pull:${pull.repo}#${pull.number}`,
      at: pull.mergedAt,
      body: <PullLine pull={pull} />,
    })),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return (
    <Section id="state-recent" title="Last 7 days">
      {rows.length === 0 ? (
        <Placeholder>Nothing changed in the last 7 days.</Placeholder>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.map((row) => (
            <li key={row.key} className="flex items-baseline gap-3">
              <span className="w-28 shrink-0 text-muted-foreground text-xs">
                {whenLabel(row.at, now)}
              </span>
              {row.body}
            </li>
          ))}
        </ul>
      )}
      {view.pullRequestsConnected ? null : (
        <Placeholder>Merged pull requests show here once Codeitoris records them.</Placeholder>
      )}
    </Section>
  );
}

function NextUp({ view }: { readonly view: StateView }) {
  return (
    <Section id="state-next" title="Next up">
      {!view.pullRequestsConnected ? (
        <Placeholder>
          What waits in dev shows here once Codeitoris records merged pull requests.
        </Placeholder>
      ) : view.waitingInDev.length === 0 ? (
        <Placeholder>Nothing waits in dev.</Placeholder>
      ) : (
        <ul aria-label="Waiting in dev" className="flex flex-col gap-1 text-sm">
          {view.waitingInDev.map((pull) => (
            <li key={`${pull.repo}#${pull.number}`}>
              <PullLine pull={pull} />
            </li>
          ))}
        </ul>
      )}
      {!view.ticketsConnected ? (
        <Placeholder>Linear tickets show here once Codeitoris reads them.</Placeholder>
      ) : view.upcoming.length === 0 ? (
        <Placeholder>No Linear ticket is in progress or next up.</Placeholder>
      ) : (
        <ul aria-label="Linear tickets" className="flex flex-col gap-1 text-sm">
          {view.upcoming.map((ticket) => (
            <li key={ticket.key}>
              <span className="font-mono text-muted-foreground text-xs">{ticket.key}</span>{" "}
              {ticket.title}{" "}
              <span className="text-muted-foreground text-xs">
                {[ticket.state, ticket.assignee, ticket.cycle].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Brief({ view, now }: { readonly view: StateView; readonly now: number }) {
  const { brief } = view;
  return (
    <details className="border-t pt-4">
      <summary className="cursor-pointer font-semibold text-sm">
        What agents are told{" "}
        <span className="font-normal text-muted-foreground">
          · {brief.tokens} of {brief.budget} tokens, built {whenLabel(brief.builtAt, now)}
        </span>
      </summary>
      <pre className="mt-3 whitespace-pre-wrap rounded-xl border bg-card p-3.5 font-mono text-xs leading-relaxed">
        {brief.text}
      </pre>
    </details>
  );
}

/** Release records of a network the member can deploy: what each slot runs, incidents, rollbacks. */
function DeploySections({ network }: { readonly network: string }) {
  const now = useNow();
  const { state, reload } = useBackendData(network, deployApi.releaseState);
  const overview = useBackendData(network, loadNetworkOverview);
  const releases = useBackendData(network, loadNetworkReleases);
  useVisibleInterval(() => {
    void reload();
    void overview.reload();
    void releases.reload();
  }, REFRESH_MS);
  if (state.kind !== "loaded") {
    return state.kind === "loading" ? (
      <LoadingRows />
    ) : (
      <SummariesProblem state={state} what="deploy records" onRetry={() => void reload()} />
    );
  }
  return (
    <>
      <SummariesProblem state={state} what="deploy records" onRetry={() => void reload()} />
      <SummariesProblem
        state={overview.state}
        what="player counts and heartbeats"
        onRetry={() => void overview.reload()}
      />
      {overview.state.kind === "loaded" && overview.state.data !== null ? (
        <p className="text-sm">{limitsLine(overview.state.data)}</p>
      ) : null}
      <Rollouts rollouts={state.data.rollouts} />
      <Environments
        state={state.data}
        health={overview.state.kind === "loaded" ? (overview.state.data?.environments ?? []) : []}
        now={now}
      />
      <Scheduled scheduled={state.data.scheduled} />
      <Incidents incidents={state.data.incidents} now={now} />
      <Rollbacks rollbacks={state.data.rollbacks} now={now} />
      <SummariesProblem
        state={releases.state}
        what="releases"
        onRetry={() => void releases.reload()}
      />
      {releases.state.kind === "loaded" ? (
        <Releases releases={releases.state.data} now={now} />
      ) : null}
    </>
  );
}

function CanDeploySections({ network }: { readonly network: string }) {
  const { state } = useBackendData(network, loadCanDeploy);
  return state.kind === "loaded" && state.data ? <DeploySections network={network} /> : null;
}

function NetworkState({ view }: { readonly view: StateView }) {
  const now = useNow();
  const shared = view.project === SHARED_CODE;
  return (
    <WorkspacePageContainer width="wide" className="gap-7">
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold text-xl">{headline(view)}</h2>
        <p className="text-muted-foreground text-sm">
          {shared
            ? "Changes to the code every network shares. Agents in shared repositories get the same picture when a session starts."
            : `What runs on ${view.displayName} right now, from the servers' own heartbeats. Agents get the same picture when a session starts.`}
        </p>
      </div>
      <SampleDataNote />
      {shared || !view.listening ? null : <Stats view={view} now={now} />}
      <Problems problems={view.problems} />
      {shared ? null : <Running view={view} now={now} />}
      {shared ? null : <CanDeploySections network={view.project} />}
      {shared ? null : <HeldDevServers held={view.heldDevServers ?? []} />}
      <Recently view={view} now={now} />
      {shared ? null : <NextUp view={view} />}
      <Brief view={view} now={now} />
    </WorkspacePageContainer>
  );
}

function ProjectState({ project }: { readonly project: string }) {
  const { state, reload } = useBackendData(project, stateApi.view);

  useVisibleInterval(() => void reload(), REFRESH_MS);

  return (
    <ScrollArea className="min-h-0 flex-1">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <LoadProblem state={state} what="the state" onRetry={() => void reload()} />
            </div>
          )}
          <NetworkState view={state.data} />
        </>
      ) : (
        <WorkspacePageContainer width="wide">
          {state.kind === "loading" ? (
            <LoadingRows />
          ) : (
            <LoadProblem state={state} what="the state" onRetry={() => void reload()} />
          )}
        </WorkspacePageContainer>
      )}
    </ScrollArea>
  );
}

function NetworkPicker({
  networks,
  project,
  onPick,
}: {
  readonly networks: ReadonlyArray<NetworkView>;
  readonly project: string;
  readonly onPick: (project: string) => void;
}) {
  const label = (slug: string) =>
    slug === SHARED_CODE
      ? SHARED_CODE_LABEL
      : (networks.find((network) => network.slug === slug)?.displayName ?? slug);
  return (
    <Select
      value={project}
      onValueChange={(value) => {
        if (value !== null && value !== project) onPick(value);
      }}
    >
      <SelectTrigger aria-label="Network" size="sm" className="w-auto min-w-40">
        <SelectValue>{label(project)}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {networks.map((network) => (
          <SelectItem key={network.slug} value={network.slug}>
            {network.displayName}
          </SelectItem>
        ))}
        <SelectItem value={SHARED_CODE}>{SHARED_CODE_LABEL}</SelectItem>
      </SelectPopup>
    </Select>
  );
}

/**
 * One network in full, behind the State page: what each server runs, scheduled deploys, incidents,
 * rollbacks, and what agents are told. See plan 7.14.
 */
export function DetailsPage() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const { state: networks, reload } = useBackendData(null, loadNetworks);
  const project =
    search.network ?? (networks.kind === "loaded" ? (networks.data[0]?.slug ?? SHARED_CODE) : null);

  return (
    <ConditorisPageShell
      area="state"
      title="Details"
      actions={
        <div className="flex items-center gap-4">
          <Link
            to="/state"
            className="text-muted-foreground text-sm underline underline-offset-4 hover:text-foreground"
          >
            Back to State
          </Link>
          {networks.kind === "loaded" && project !== null ? (
            <NetworkPicker
              networks={networks.data}
              project={project}
              onPick={(network) => void navigate({ to: "/state/details", search: { network } })}
            />
          ) : null}
        </div>
      }
    >
      {networks.kind === "failed" ? (
        <WorkspacePageContainer width="wide">
          <LoadProblem state={networks} what="your networks" onRetry={() => void reload()} />
        </WorkspacePageContainer>
      ) : project === null ? (
        <WorkspacePageContainer width="wide">
          <LoadingRows />
        </WorkspacePageContainer>
      ) : (
        <ProjectState key={project} project={project} />
      )}
    </ConditorisPageShell>
  );
}
