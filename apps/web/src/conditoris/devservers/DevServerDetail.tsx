/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { CheckIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";

import { useNow } from "../board/useNow";
import { StatusPill } from "../StatusPill";
import { useBackendData } from "../useBackendData";
import {
  clockOf,
  operationLabel,
  placeLine,
  resetBlock,
  restoreStage,
  type ServerState,
  serverState,
  statePill,
  waitingLine,
} from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { DevServerView, MineView, OperationView, StatusView } from "./devServerSchemas";
import { Backups } from "./Backups";
import { ExtensionRow } from "./ExtensionRow";
import { LeaveQueueButton } from "./LeaveQueueButton";
import { ReleaseForm } from "./ReleaseForm";
import { ResetControl } from "./ResetControl";
import { RestoreProgress } from "./RestoreProgress";
import { ServerNow } from "./ServerNow";
import { StateReports } from "./StateReports";
import { useVisibleInterval } from "./useVisibleInterval";

// A reset or conversion moves a step every few seconds to minutes.
const BUSY_POLL_MS = 3_000;
const IDLE_POLL_MS = 30_000;

function Section({
  id,
  title,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 border-t pt-4">
      <h3 id={id} className="font-semibold text-sm">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Progress({ operation }: { readonly operation: OperationView }) {
  const running = operation.finishedAt == null;
  return (
    <div className="flex flex-col gap-1.5 text-sm" role={running ? "status" : undefined}>
      <span className="font-medium">
        {running ? operationLabel(operation.kind) : `${operationLabel(operation.kind)} failed`}
        <span className="font-normal text-muted-foreground"> · {operation.by}</span>
      </span>
      <ul className="flex flex-col gap-1">
        {(operation.done ?? []).map((step) => (
          <li key={step} className="flex items-center gap-2 text-muted-foreground">
            <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {step}
          </li>
        ))}
        {running ? (
          <li className="flex items-center gap-2">
            <Spinner className="size-3.5" />
            {operation.step}
          </li>
        ) : null}
      </ul>
      {operation.error == null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          Stopped at "{operation.step}": {operation.error}
        </p>
      )}
    </div>
  );
}

function LeaseSection({
  server,
  state,
  onReleased,
}: {
  readonly server: DevServerView;
  readonly state: ServerState;
  readonly onReleased: (line: string) => void;
}) {
  const [releasing, setReleasing] = useState(false);
  switch (state.kind) {
    case "free":
      return (
        <p className="text-muted-foreground text-sm">
          Nobody holds it. A session takes it with lease_request.
        </p>
      );
    case "converting":
    case "resetting":
      return <Progress operation={state.operation} />;
    case "teammate":
    case "queued":
      return (
        <div className="flex flex-col gap-1 text-sm">
          <span>
            {state.lease.holder} holds it for "{state.lease.purpose}" since{" "}
            {clockOf(state.lease.startedAt)}.
          </span>
          <span className="text-muted-foreground">
            {waitingLine(state.lease.waiting ?? server.queue ?? [])}
          </span>
          {state.kind === "queued" ? (
            <>
              <span className="mt-2">{placeLine(state.place)}</span>
              <span className="text-muted-foreground">{state.place.estimate}</span>
              <div className="self-start">
                <LeaveQueueButton place={state.place} />
              </div>
            </>
          ) : null}
        </div>
      );
    case "mine":
    case "expiring":
      return (
        <div className="flex flex-col gap-3 text-sm">
          {state.kind === "expiring" ? <ExtensionRow lease={state.lease} /> : null}
          <div className="flex flex-col gap-1">
            <span>
              Your session holds it for "{state.lease.purpose}". It renews while the session works,
              and ends at {clockOf(state.lease.expiresAt)} if it goes quiet.
            </span>
            <span className="text-muted-foreground">{waitingLine(state.lease.waiting ?? [])}</span>
          </div>
          {releasing ? (
            <ReleaseForm
              lease={state.lease}
              onCancel={() => setReleasing(false)}
              onReleased={(released) => {
                setReleasing(false);
                onReleased(
                  released.next == null
                    ? `Released ${server.name}. Its report is saved for the next session.`
                    : `Released ${server.name}. ${released.next} has it now, with your report.`,
                );
              }}
            />
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => setReleasing(true)}
            >
              Release
            </Button>
          )}
        </div>
      );
  }
}

type RestoreWatch = {
  readonly server: string;
  readonly backup: string;
  readonly startedAt: number;
};

function Body({
  status,
  stale,
  mine,
  restore,
  onRestore,
  onChanged,
}: {
  readonly status: StatusView;
  /** The last reload failed, so `status` is from an earlier one. */
  readonly stale: boolean;
  readonly mine: MineView | null;
  readonly restore: RestoreWatch | null;
  /** A restore started from here, or null once the server was started after it. */
  readonly onRestore: (backup: string | null) => void;
  readonly onChanged: () => void;
}) {
  const now = useNow();
  const [notice, setNotice] = useState<string | null>(null);
  const { server } = status;
  const state = serverState(server, mine);
  const holding = state.kind === "mine" || state.kind === "expiring";
  const failed = server.operation?.error != null ? server.operation : null;
  const meta = [server.network, server.gamemode, `${server.mode} mode`, status.state]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="font-semibold text-base">{server.name}</h2>
        <span className="text-muted-foreground text-xs">{meta}</span>
        <StatusPill {...statePill(state)} className="self-start" />
        {status.note == null ? null : (
          <span className="text-muted-foreground text-xs">{status.note}</span>
        )}
      </div>

      {notice === null ? null : (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}

      <LeaseSection
        server={server}
        state={state}
        onReleased={(line) => {
          setNotice(line);
          onChanged();
        }}
      />
      {failed !== null && state.kind !== "converting" && state.kind !== "resetting" ? (
        <Progress operation={failed} />
      ) : null}

      {status.now == null ? null : (
        <Section id="devserver-now" title="On it now">
          <ServerNow now={status.now} />
        </Section>
      )}

      <Section id="devserver-backups" title="Backups">
        {restore === null ? null : (
          <RestoreProgress
            server={server.name}
            backup={restore.backup}
            stage={restoreStage(status, stale, restore.startedAt, now)}
            holding={holding}
            onStarted={(line) => {
              setNotice(line);
              onRestore(null);
              onChanged();
            }}
          />
        )}
        <Backups
          server={server.name}
          backups={status.backups ?? null}
          holding={holding}
          now={now}
          onDone={(line) => {
            setNotice(line);
            onChanged();
          }}
          onRestoreStarted={(backup) => {
            setNotice(null);
            onRestore(backup);
          }}
        />
      </Section>

      <Section id="devserver-reports" title="What earlier leases left">
        {server.resetSuggested == null ? null : (
          <p className="flex items-start gap-2 text-sm">
            <TriangleAlertIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning-foreground"
            />
            <span>
              {server.changesSinceReset} leases have left changes since the last reset. A reset
              gives the next test a clean start.
            </span>
          </p>
        )}
        <StateReports reports={status.reports ?? []} now={now} />
        <ResetControl
          server={server}
          block={resetBlock(server, mine)}
          onStarted={() => {
            setNotice(null);
            onChanged();
          }}
        />
      </Section>
    </div>
  );
}

/** The selected dev server: who holds it, what earlier leases left, and its actions. */
export function DevServerDetail({
  name,
  mine,
  onChanged,
  onClose,
}: {
  readonly name: string;
  readonly mine: MineView | null;
  /** Something changed that the list shows too. */
  readonly onChanged: () => void;
  readonly onClose: () => void;
}) {
  const { state, reload } = useBackendData(name, devServersApi.server);
  const now = useNow();
  const [watched, setWatched] = useState<RestoreWatch | null>(null);
  const restore = watched?.server === name ? watched : null;
  const restoring =
    restore !== null &&
    state.kind === "loaded" &&
    restoreStage(state.data, state.staleBecause !== null, restore.startedAt, now) === "restoring";
  const operation = state.kind === "loaded" ? state.data.server.operation : null;
  const busy = (operation != null && operation.finishedAt == null) || restoring;

  useVisibleInterval(() => void reload(), busy ? BUSY_POLL_MS : IDLE_POLL_MS);

  return (
    <aside
      aria-label="Selected dev server"
      className="flex min-h-0 w-full shrink-0 flex-col border-t bg-card lg:w-96 lg:border-t-0 lg:border-l"
    >
      <div className="flex justify-end px-3 pt-3">
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-6 pb-8">
          {state.kind === "loading" ? (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : state.kind === "failed" ? (
            <div className="flex flex-col gap-2">
              <p role="alert" className="text-destructive-foreground text-sm">
                {state.message}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => void reload()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <Body
              status={state.data}
              stale={state.staleBecause !== null}
              mine={mine}
              restore={restore}
              onRestore={(backup) => {
                if (backup === null) {
                  setWatched(null);
                  return;
                }
                const startedAt = Date.now();
                onChanged();
                // watch only once the state read after the restore is in, so the old one never reads as done
                void reload().then(() => setWatched({ server: name, backup, startedAt }));
              }}
              onChanged={() => {
                onChanged();
                void reload();
              }}
            />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
