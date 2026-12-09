/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useNavigate, useSearch } from "@tanstack/react-router";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useEffect } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { cn } from "~/lib/utils";

import { useNow } from "../board/useNow";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { DevServerDetail } from "./DevServerDetail";
import {
  clockOf,
  extensionsDue,
  groupOf,
  placeLine,
  rowLine,
  type ServerGroup,
  serverState,
  statePill,
} from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { DevPoolView, DevServerView, MineView } from "./devServerSchemas";
import { ExtensionRow } from "./ExtensionRow";
import { LeaveQueueButton } from "./LeaveQueueButton";
import { useMyLeasesPolling, useMyLeasesStore } from "./myLeasesStore";

// Leases renew and queues move on the minute scale; this keeps "18m left" honest.
const REFRESH_MS = 15_000;

const GROUPS: ReadonlyArray<{ readonly group: ServerGroup; readonly title: string }> = [
  { group: "yours", title: "Yours" },
  { group: "free", title: "Free" },
  { group: "in-use", title: "In use" },
];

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

function PanelNotice({
  pool,
  onSynced,
}: {
  readonly pool: DevPoolView;
  readonly onSynced: () => void;
}) {
  const action = useAction<"sync">();
  if (pool.panel !== "unreachable" && pool.panel !== "syncing") return null;
  const sync = () =>
    void action.run("sync", devServersApi.sync).then((synced) => {
      if (synced !== null) onSynced();
    });
  const unreachable = pool.panel === "unreachable";
  return (
    <div className="flex items-start gap-3 border-b pb-4" role="status">
      {unreachable ? (
        <TriangleAlertIcon
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-warning-foreground"
        />
      ) : (
        <Spinner className="mt-0.5 size-4 shrink-0" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium text-sm">
          {unreachable ? "Can't reach the panel" : "Reading the panel for the first time"}
        </span>
        <span className="text-muted-foreground text-sm">
          {unreachable
            ? `${pool.lastSyncAt == null ? "Nothing has been read from it yet." : `Showing the servers as they were at ${clockOf(pool.lastSyncAt)}.`} ${pool.error ?? ""}`
            : "Servers show here once the backend has read the panel's server list."}
        </span>
        {action.errorFor("sync") === null ? null : (
          <span role="alert" className="text-destructive-foreground text-xs">
            {action.errorFor("sync")}
          </span>
        )}
      </div>
      {unreachable ? (
        <Button size="sm" variant="outline" disabled={action.pending !== null} onClick={sync}>
          {action.pending === "sync" ? <Spinner /> : null}
          Try again
        </Button>
      ) : null}
    </div>
  );
}

function YourTurn({ mine }: { readonly mine: MineView | null }) {
  const due = extensionsDue(mine);
  const queued = mine?.queued ?? [];
  if (due.length === 0 && queued.length === 0) return null;
  return (
    <>
      {due.length === 0 ? null : (
        <Section
          id="devservers-needs-you"
          title={
            <>
              Needs you <Badge variant="warning">{due.length}</Badge>
            </>
          }
        >
          <ul className="border-b">
            {due.map((lease, index) => (
              <li key={lease.id} className="border-t py-3">
                <ExtensionRow lease={lease} primary={index === 0} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {queued.length === 0 ? null : (
        <Section id="devservers-queue" title="Waiting in line">
          <ul className="border-b">
            {queued.map((place) => (
              <li key={place.id ?? place.wanted} className="flex items-start gap-3 border-t py-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                  <span>{placeLine(place)}</span>
                  <span className="text-muted-foreground text-xs">{place.estimate}</span>
                </span>
                <LeaveQueueButton place={place} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function ServerRow({
  server,
  mine,
  selected,
  now,
  onSelect,
}: {
  readonly server: DevServerView;
  readonly mine: MineView | null;
  readonly selected: boolean;
  readonly now: number;
  readonly onSelect: () => void;
}) {
  const state = serverState(server, mine);
  return (
    <li className={cn("-mx-2.5 rounded-lg hover:bg-accent", selected && "bg-accent")}>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-foreground text-sm">{server.name}</span>
          <span className="truncate text-muted-foreground text-xs">
            {rowLine(server, state, now)}
          </span>
        </span>
        <StatusPill {...statePill(state)} />
      </button>
    </li>
  );
}

function OutOfPool({ pool }: { readonly pool: DevPoolView }) {
  if (pool.notInPool.length === 0 && pool.untagged === 0) return null;
  return (
    <Section id="devservers-out" title="Not in the pool">
      <ul className="flex flex-col gap-1.5 text-sm">
        {pool.notInPool.map((server) => (
          <li key={server.name}>
            <span className="font-medium">{server.name}</span>{" "}
            <span className="text-muted-foreground">{server.reason}.</span>
          </li>
        ))}
        {pool.untagged === 0 ? null : (
          <li className="text-muted-foreground">
            {pool.untagged === 1
              ? "1 panel server has no tags, so Codeitoris leaves it alone."
              : `${pool.untagged} panel servers have no tags, so Codeitoris leaves them alone.`}
          </li>
        )}
      </ul>
    </Section>
  );
}

function Pool({
  pool,
  mine,
  selected,
  onSelect,
  onSynced,
}: {
  readonly pool: DevPoolView;
  readonly mine: MineView | null;
  readonly selected: string | null;
  readonly onSelect: (name: string) => void;
  readonly onSynced: () => void;
}) {
  const now = useNow();
  if (pool.panel === "off") {
    return (
      <Empty className="min-h-64">
        <EmptyHeader>
          <EmptyTitle>Dev servers are off</EmptyTitle>
          <EmptyDescription>
            Your team's backend has no Pterodactyl panel configured, so there is no pool to lease
            from. An admin connects the panel.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <>
      <PanelNotice pool={pool} onSynced={onSynced} />
      <YourTurn mine={mine} />
      {pool.servers.length === 0 && pool.panel === "ok" ? (
        <Empty size="compact" className="min-h-40">
          <EmptyHeader>
            <EmptyTitle>No dev pool servers</EmptyTitle>
            <EmptyDescription>
              Tag a panel server with DEV_POOL=true, ENVIRONMENT=development, NETWORK and GAMEMODE,
              and it shows here after the next read.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        GROUPS.map(({ group, title }) => {
          const servers = pool.servers.filter((server) => groupOf(server, mine) === group);
          if (servers.length === 0) return null;
          return (
            <Section key={group} id={`devservers-${group}`} title={title}>
              <ul aria-label={title}>
                {servers.map((server) => (
                  <ServerRow
                    key={server.id}
                    server={server}
                    mine={mine}
                    selected={server.name === selected}
                    now={now}
                    onSelect={() => onSelect(server.name)}
                  />
                ))}
              </ul>
            </Section>
          );
        })
      )}
      <OutOfPool pool={pool} />
    </>
  );
}

/** Dev servers: the shared test pool from the panel, its queue, and what each lease left behind. */
export function DevServersPage() {
  const navigate = useNavigate();
  const selected = useSearch({ strict: false }).server ?? null;
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const { state, reload } = useBackendData(null, devServersApi.pool);
  const mine = useMyLeasesStore((store) => store.mine);
  const loadMine = useMyLeasesStore((store) => store.load);
  useMyLeasesPolling(signedIn);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no dev server stream.
  useEffect(() => {
    const interval = window.setInterval(() => {
      void reload();
      void loadMine();
    }, REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [reload, loadMine]);

  const select = (server: string | null) =>
    void navigate({ to: "/dev-servers", search: server === null ? {} : { server } });
  const refresh = () => {
    void reload();
    void loadMine();
  };

  return (
    <ConditorisPageShell area="dev-servers" title="Dev servers">
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="wide" className="gap-6">
            <div className="flex flex-col gap-1">
              <h2 className="font-semibold text-xl">Dev pool</h2>
              <p className="text-muted-foreground text-sm">
                Shared test servers from the panel. Sessions take turns through the queue, and each
                one leaves a report of what it changed for the next.
              </p>
            </div>
            {state.kind === "loaded" ? (
              <>
                <LoadProblem state={state} what="dev servers" onRetry={refresh} />
                <Pool
                  pool={state.data}
                  mine={mine}
                  selected={selected}
                  onSelect={select}
                  onSynced={refresh}
                />
              </>
            ) : state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <LoadProblem state={state} what="dev servers" onRetry={refresh} />
            )}
          </WorkspacePageContainer>
        </ScrollArea>
        {selected === null ? null : (
          <DevServerDetail
            key={selected}
            name={selected}
            mine={mine}
            onChanged={refresh}
            onClose={() => select(null)}
          />
        )}
      </div>
    </ConditorisPageShell>
  );
}
