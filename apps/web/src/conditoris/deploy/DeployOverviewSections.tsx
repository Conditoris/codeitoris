/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  EnvironmentHealthView,
  Incident,
  ReleaseView,
  RolloutStateView,
  RolloutView,
  SlotView,
} from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

import { whenLabel } from "../state/statePresentation";
import { StatusPill } from "../StatusPill";
import { serversByRelease } from "./deployModel";
import { healthLine, productionLine, SMOKE_PILL } from "./releaseModel";

export function Section({
  id,
  title,
  count,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="flex items-center gap-2 font-semibold text-sm">
        {title}
        {count === undefined || count === 0 ? null : <Badge variant="secondary">{count}</Badge>}
      </h3>
      {children}
    </section>
  );
}

const linkClass =
  "text-muted-foreground text-xs underline underline-offset-4 hover:text-foreground";

const ROLLOUT_PILL: Record<
  RolloutView["state"],
  { tone: "info" | "warning" | "error" | "success"; label: string }
> = {
  running: { tone: "info", label: "Rolling out" },
  failed: { tone: "error", label: "Failed" },
  refused: { tone: "warning", label: "Refused" },
  completed: { tone: "success", label: "Finished" },
};

function Rollout({ rollout }: { readonly rollout: RolloutView }) {
  const pill = ROLLOUT_PILL[rollout.state];
  const done = rollout.servers.filter((server) => server.updated).length;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">
          {rollout.name} to {rollout.environment} {rollout.scope}
        </span>
        <StatusPill
          tone={pill.tone}
          glyph={rollout.state === "running" ? "in-progress" : "attention"}
          label={`${pill.label}, ${done} of ${rollout.servers.length} servers`}
        />
      </p>
      {rollout.servers.length === 0 ? null : (
        <ul aria-label={`Servers in ${rollout.id}`} className="flex flex-col gap-1 text-sm">
          {serversByRelease(rollout).map((group) => (
            <li key={group.release}>
              <span className="font-medium">{group.release}</span>
              <span className="text-muted-foreground">: {group.servers.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
      {rollout.attention == null ? null : (
        <p className="text-muted-foreground text-sm">{rollout.attention}</p>
      )}
      <p className="text-sm">
        <span className="font-medium">Safe next step.</span> {rollout.next}
      </p>
    </div>
  );
}

export function Rollouts({ rollouts }: { readonly rollouts: ReadonlyArray<RolloutView> }) {
  const open = rollouts.filter((rollout) => rollout.state !== "completed");
  if (open.length === 0) return null;
  return (
    <Section id="deploy-rollouts" title="Deploys in progress or stuck">
      <div className="flex flex-col gap-5">
        {open.map((rollout) => (
          <Rollout key={rollout.id} rollout={rollout} />
        ))}
      </div>
    </Section>
  );
}

const SLOT_COLUMNS = "grid grid-cols-[6rem_9rem_minmax(0,1fr)_7.5rem] gap-3";

function SlotRow({
  slot,
  network,
  now,
}: {
  readonly slot: SlotView;
  readonly network: string;
  readonly now: number;
}) {
  return (
    <li className={cn(SLOT_COLUMNS, "items-center border-b py-2.5 text-sm")}>
      <span className="font-medium capitalize">{slot.environment}</span>
      <span className="truncate text-muted-foreground">{slot.slot}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="truncate">{slot.name}</span>
        {slot.previous == null ? null : (
          <span className="text-muted-foreground text-xs">after {slot.previous}</span>
        )}
        <Link
          to="/deploy/changelog/$releaseId"
          params={{ releaseId: slot.name }}
          search={{ network, id: slot.release }}
          className={linkClass}
        >
          Changelog
        </Link>
      </span>
      <span className="text-muted-foreground">{whenLabel(slot.since, now)}</span>
    </li>
  );
}

function Heartbeats({
  health,
  now,
}: {
  readonly health: ReadonlyArray<EnvironmentHealthView>;
  readonly now: number;
}) {
  const lines = health.flatMap((one) => {
    const line = healthLine(one, now);
    return line === null ? [] : [{ one, line }];
  });
  if (lines.length === 0) return null;
  return (
    <ul aria-label="Server heartbeats" className="flex flex-col gap-1 text-sm">
      {lines.map(({ one, line }) => (
        <li key={one.environment} className="flex flex-wrap items-center gap-2">
          <span className="font-medium capitalize">{one.environment}</span>
          {one.serversSilent === 0 ? (
            <span className="text-muted-foreground">{line}</span>
          ) : (
            <StatusPill tone="warning" glyph="attention" label={line} />
          )}
        </li>
      ))}
    </ul>
  );
}

export function Environments({
  state,
  health,
  now,
}: {
  readonly state: RolloutStateView;
  readonly health: ReadonlyArray<EnvironmentHealthView>;
  readonly now: number;
}) {
  return (
    <Section id="deploy-environments" title="What runs where">
      {state.live.length === 0 ? (
        <p className="text-muted-foreground text-sm">No release went out through Codeitoris yet.</p>
      ) : (
        <div className="flex flex-col">
          <div
            aria-hidden="true"
            className={cn(
              SLOT_COLUMNS,
              "border-b pb-1.5 font-medium text-muted-foreground text-xs",
            )}
          >
            <span>Environment</span>
            <span>Slot</span>
            <span>Release</span>
            <span>Since</span>
          </div>
          <ul aria-label="Environments">
            {state.live.map((slot) => (
              <SlotRow
                key={`${slot.environment}:${slot.slot}`}
                slot={slot}
                network={state.network}
                now={now}
              />
            ))}
          </ul>
        </div>
      )}
      <Heartbeats health={health} now={now} />
      {state.notes.map((note) => (
        <p key={note} className="text-sm">
          {note}
        </p>
      ))}
    </Section>
  );
}

function ReleaseRow({ view, now }: { readonly view: ReleaseView; readonly now: number }) {
  const release = view.release;
  const smoke = release.smoke == null ? null : SMOKE_PILL[release.smoke.state];
  return (
    <li className="flex flex-col gap-1 border-b py-2.5 text-sm">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{release.name}</span>
        {release.hotfix ? <Badge variant="secondary">Hot patch</Badge> : null}
        {smoke === null ? null : (
          <StatusPill
            tone={smoke.tone}
            glyph={release.smoke?.state === "pending" ? "in-progress" : "attention"}
            label={smoke.label}
          />
        )}
        <Link
          to="/deploy/changelog/$releaseId"
          params={{ releaseId: release.name }}
          search={{ network: release.network, id: release.id }}
          className={linkClass}
        >
          Details
        </Link>
      </span>
      <span className="text-muted-foreground text-xs">
        {release.productionAt == null
          ? `Registered ${whenLabel(release.registeredAt, now)}`
          : `On production since ${whenLabel(release.productionAt, now)}`}
        . {productionLine(view)}
      </span>
      {release.signal == null ? null : (
        <span className="text-muted-foreground text-xs">{release.signal}</span>
      )}
    </li>
  );
}

export function Releases({
  releases,
  now,
}: {
  readonly releases: ReadonlyArray<ReleaseView>;
  readonly now: number;
}) {
  if (releases.length === 0) return null;
  return (
    <Section id="deploy-releases" title="Releases">
      <ul aria-label="Releases" className="flex flex-col">
        {releases.map((view) => (
          <ReleaseRow key={view.release.id} view={view} now={now} />
        ))}
      </ul>
    </Section>
  );
}

export function Scheduled({ scheduled }: { readonly scheduled: ReadonlyArray<string> }) {
  if (scheduled.length === 0) return null;
  return (
    <Section id="deploy-scheduled" title="Scheduled deploys">
      <ul className="flex flex-col gap-1.5 text-sm">
        {scheduled.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </Section>
  );
}

export function Rollbacks({
  rollbacks,
  now,
}: {
  readonly rollbacks: ReadonlyArray<RolloutView>;
  readonly now: number;
}) {
  if (rollbacks.length === 0) return null;
  return (
    <Section id="deploy-rollbacks" title="Rollbacks">
      <ul className="flex flex-col gap-2 text-sm">
        {rollbacks.map((rollback) => (
          <li key={rollback.id} className="flex flex-col">
            <span>
              {rollback.environment} {rollback.scope} back to {rollback.name}
              {rollback.previous == null ? "" : ` from ${rollback.previous}`}
              <span className="text-muted-foreground">
                {" "}
                · {rollback.requestedBy}, {whenLabel(rollback.createdAt, now)}
              </span>
            </span>
            {rollback.reason == null ? null : (
              <span className="text-muted-foreground">{rollback.reason}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function IncidentRow({ incident, now }: { readonly incident: Incident; readonly now: number }) {
  const open = incident.ended == null;
  return (
    <li className="flex flex-col gap-0.5 text-sm">
      <span className="flex flex-wrap items-center gap-2">
        {incident.title}
        <StatusPill
          tone={open ? "error" : "neutral"}
          glyph={open ? "attention" : "done"}
          label={open ? "Open" : "Closed"}
        />
      </span>
      <span className="text-muted-foreground text-xs">
        Started {whenLabel(incident.started, now)} by {incident.openedByName}
        {incident.ended == null
          ? ""
          : `, closed ${whenLabel(incident.ended, now)} by ${incident.closedByName ?? "someone"}`}
        {incident.servers.length === 0 ? "" : ` · ${incident.servers.join(", ")}`}
      </span>
    </li>
  );
}

export function Incidents({
  incidents,
  now,
}: {
  readonly incidents: ReadonlyArray<Incident>;
  readonly now: number;
}) {
  if (incidents.length === 0) return null;
  return (
    <Section
      id="deploy-incidents"
      title="Incidents"
      count={incidents.filter((incident) => incident.ended == null).length}
    >
      <ul className="flex flex-col gap-2">
        {incidents.map((incident) => (
          <IncidentRow key={incident.id} incident={incident} now={now} />
        ))}
      </ul>
    </Section>
  );
}
