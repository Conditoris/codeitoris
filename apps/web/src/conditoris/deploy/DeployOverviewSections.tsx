/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  DeployOverview,
  EnvironmentState,
  Incident,
  Release,
  RolloutState,
  ScheduledDeploy,
  SentrySignal,
} from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

import { whenLabel } from "../state/statePresentation";
import { StatusPill } from "../StatusPill";
import {
  failedCheckLine,
  safeNextStep,
  serversByRelease,
  signalFor,
  SMOKE_LABEL,
  SMOKE_PILL,
  stagingVsProduction,
} from "./deployModel";
import { SentryPill, TopIssues } from "./SentrySignal";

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

function ActionLink({ actionId, children }: { actionId: string; children: ReactNode }) {
  return (
    <Link to="/deploy/actions/$actionId" params={{ actionId }} className={linkClass}>
      {children}
    </Link>
  );
}

const ROLLOUT_LABEL: Record<RolloutState["state"], string> = {
  running: "Rolling out",
  paused: "Paused",
  failed: "Failed",
  finished: "Finished",
};

function Rollout({ rollout }: { readonly rollout: RolloutState }) {
  const next = safeNextStep(rollout);
  const done = rollout.servers.filter((server) => server.release === rollout.release).length;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">
          {rollout.release} to {rollout.environment}
        </span>
        <StatusPill
          tone={rollout.state === "running" ? "info" : "warning"}
          glyph={rollout.state === "running" ? "in-progress" : "attention"}
          label={`${ROLLOUT_LABEL[rollout.state]}, ${done} of ${rollout.servers.length} servers`}
        />
      </p>
      <ul aria-label={`Servers in ${rollout.jobId}`} className="flex flex-col gap-1 text-sm">
        {serversByRelease(rollout).map((group) => (
          <li key={group.release}>
            <span className="font-medium">{group.release}</span>
            <span className="text-muted-foreground">: {group.servers.join(", ")}</span>
          </li>
        ))}
      </ul>
      {rollout.servers
        .filter((server) => server.detail != null)
        .map((server) => (
          <p key={server.name} className="text-muted-foreground text-sm">
            {server.name}: {server.detail}
          </p>
        ))}
      {next === null ? null : (
        <p className="text-sm">
          <span className="font-medium">Safe next step.</span> {next}
        </p>
      )}
    </div>
  );
}

export function Rollouts({ rollouts }: { readonly rollouts: ReadonlyArray<RolloutState> }) {
  const open = rollouts.filter((rollout) => rollout.state !== "finished");
  if (open.length === 0) return null;
  return (
    <Section id="deploy-rollouts" title="Deploys in progress">
      <div className="flex flex-col gap-5">
        {open.map((rollout) => (
          <Rollout key={rollout.jobId} rollout={rollout} />
        ))}
      </div>
    </Section>
  );
}

const ENV_COLUMNS = "grid grid-cols-[6rem_minmax(0,1fr)_7.5rem_5rem] gap-3";

function EnvironmentRow({
  env,
  signal,
  now,
}: {
  readonly env: EnvironmentState;
  readonly signal: SentrySignal | undefined;
  readonly now: number;
}) {
  return (
    <li className={cn(ENV_COLUMNS, "items-center border-b py-2.5 text-sm")}>
      <span className="font-medium capitalize">{env.environment}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="truncate">{env.release ?? "No release yet"}</span>
        {env.staleSince == null ? null : (
          <StatusPill
            tone="warning"
            glyph="attention"
            label={`Stale since ${whenLabel(env.staleSince, now)}`}
          />
        )}
        <SentryPill signal={signal} />
      </span>
      <span className="text-muted-foreground">
        {env.since == null ? "" : whenLabel(env.since, now)}
      </span>
      <span className={cn(env.serversReporting < env.servers && "text-warning-foreground")}>
        {env.serversReporting} of {env.servers}
      </span>
    </li>
  );
}

export function Environments({
  overview,
  now,
}: {
  readonly overview: DeployOverview;
  readonly now: number;
}) {
  const comparison = stagingVsProduction(overview);
  return (
    <Section id="deploy-environments" title="What runs where">
      <div className="flex flex-col">
        <div
          aria-hidden="true"
          className={cn(ENV_COLUMNS, "border-b pb-1.5 font-medium text-muted-foreground text-xs")}
        >
          <span>Environment</span>
          <span>Release</span>
          <span>Since</span>
          <span>Servers</span>
        </div>
        <ul aria-label="Environments">
          {overview.environments.map((env) => (
            <EnvironmentRow
              key={env.environment}
              env={env}
              signal={signalFor(overview.sentry, env.release, env.environment)}
              now={now}
            />
          ))}
        </ul>
      </div>
      {comparison === null ? null : <p className="text-sm">{comparison}</p>}
    </Section>
  );
}

export function Promotion({ overview }: { readonly overview: DeployOverview }) {
  const promotion = overview.promotion;
  if (promotion == null) return null;
  return (
    <Section id="deploy-promotion" title="Ready to promote from dev">
      <ol aria-label="Promotion order" className="flex flex-col gap-1 text-sm">
        {promotion.repos.map((repo, index) => (
          <li key={repo.repo}>
            <span className="text-muted-foreground">{index + 1}.</span> {repo.repo}{" "}
            <span className="font-mono text-muted-foreground text-xs">{repo.commit}</span>{" "}
            <span className="text-muted-foreground">
              · {repo.pulls} {repo.pulls === 1 ? "PR" : "PRs"}
            </span>
          </li>
        ))}
      </ol>
      {promotion.actionId == null ? null : (
        <ActionLink actionId={promotion.actionId}>Open the promotion to confirm it</ActionLink>
      )}
    </Section>
  );
}

const SCHEDULE_PILL: Record<
  ScheduledDeploy["state"],
  { tone: "info" | "warning" | "error" | "neutral"; label: string }
> = {
  waiting: { tone: "info", label: "Scheduled" },
  waiting_for_watcher: { tone: "warning", label: "Waiting for a watcher" },
  did_not_start: { tone: "error", label: "Didn't start" },
  lapsed: { tone: "neutral", label: "Lapsed" },
};

export function Scheduled({
  scheduled,
  now,
}: {
  readonly scheduled: ReadonlyArray<ScheduledDeploy>;
  readonly now: number;
}) {
  if (scheduled.length === 0) return null;
  return (
    <Section id="deploy-scheduled" title="Scheduled deploys">
      <ul className="flex flex-col gap-3 text-sm">
        {scheduled.map((item) => {
          const pill = SCHEDULE_PILL[item.state];
          return (
            <li key={item.actionId} className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                {item.release} to {item.environment}, {whenLabel(item.startAt, now)}
                <StatusPill
                  tone={pill.tone}
                  glyph={item.state === "waiting" ? "not-started" : "attention"}
                  label={pill.label}
                />
                <ActionLink actionId={item.actionId}>Open</ActionLink>
              </span>
              {item.failedCheck == null ? null : (
                <span className="text-muted-foreground">{failedCheckLine(item.failedCheck)}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

const LANE_LABEL: Record<Release["lane"], string> = {
  release: "Release",
  hotfix: "Hotfix",
  content: "Content",
};

export function Releases({
  releases,
  sentry,
}: {
  readonly releases: ReadonlyArray<Release>;
  readonly sentry: ReadonlyArray<SentrySignal>;
}) {
  if (releases.length === 0) return null;
  return (
    <Section id="deploy-releases" title="Recent releases">
      <ul className="flex flex-col">
        {releases.map((release) => (
          <li key={release.id} className="flex flex-col gap-1 border-b py-2.5 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{release.name}</span>
              <span className="text-muted-foreground">
                {LANE_LABEL[release.lane]} · {release.pulls.length}{" "}
                {release.pulls.length === 1 ? "PR" : "PRs"} · needs {release.required}{" "}
                {release.required === 1 ? "confirmer" : "confirmers"}
              </span>
              <StatusPill
                {...SMOKE_PILL[release.smoke]}
                label={`Smoke ${SMOKE_LABEL[release.smoke]}`}
              />
              {sentry
                .filter((signal) => signal.release === release.name)
                .map((signal) => (
                  <span key={signal.environment} className="inline-flex items-center gap-1">
                    <span className="text-muted-foreground text-xs">{signal.environment}</span>
                    <SentryPill signal={signal} />
                  </span>
                ))}
              {release.behindProduction === true ? (
                <StatusPill tone="warning" glyph="attention" label="Behind production" />
              ) : null}
              <Link
                to="/deploy/changelog/$releaseId"
                params={{ releaseId: release.id }}
                className={linkClass}
              >
                Changelog
              </Link>
            </span>
            {release.smokeOverrideReason == null ? null : (
              <span className="text-muted-foreground">
                Smoke check skipped or overridden: {release.smokeOverrideReason}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Rollbacks({
  overview,
  now,
}: {
  readonly overview: DeployOverview;
  readonly now: number;
}) {
  if (overview.rollbacks.length === 0) return null;
  return (
    <Section id="deploy-rollbacks" title="Rollbacks">
      <ul className="flex flex-col gap-2 text-sm">
        {overview.rollbacks.map((rollback) => (
          <li key={`${rollback.from}:${rollback.at}`} className="flex flex-col">
            <span>
              {rollback.environment} from {rollback.from} to {rollback.to}
              <span className="text-muted-foreground">
                {" "}
                · {rollback.by}, {whenLabel(rollback.at, now)}
              </span>
            </span>
            <span className="text-muted-foreground">{rollback.reason}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function IncidentRow({
  incident,
  sentryBaseUrl,
  now,
}: {
  readonly incident: Incident;
  readonly sentryBaseUrl: string | null | undefined;
  readonly now: number;
}) {
  const open = incident.endedAt == null;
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
        Started {whenLabel(incident.startedAt, now)} by {incident.openedBy}
        {open
          ? ""
          : `, closed ${whenLabel(incident.endedAt!, now)} by ${incident.closedBy ?? "someone"}`}
        {incident.servers.length === 0 ? "" : ` · ${incident.servers.join(", ")}`}
      </span>
      {incident.spike == null ? null : (
        <div className="mt-1 flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">
            Opened by an error spike after {incident.spike.release} reached{" "}
            {incident.spike.environment}.
          </span>
          <TopIssues signal={incident.spike} sentryBaseUrl={sentryBaseUrl} />
        </div>
      )}
    </li>
  );
}

export function Incidents({
  incidents,
  sentryBaseUrl,
  now,
}: {
  readonly incidents: ReadonlyArray<Incident>;
  readonly sentryBaseUrl: string | null | undefined;
  readonly now: number;
}) {
  if (incidents.length === 0) return null;
  const ordered = incidents.toSorted(
    (a, b) => Number(a.endedAt != null) - Number(b.endedAt != null),
  );
  return (
    <Section
      id="deploy-incidents"
      title="Incidents"
      count={incidents.filter((incident) => incident.endedAt == null).length}
    >
      <ul className="flex flex-col gap-2">
        {ordered.map((incident) => (
          <IncidentRow
            key={incident.id}
            incident={incident}
            sentryBaseUrl={sentryBaseUrl}
            now={now}
          />
        ))}
      </ul>
    </Section>
  );
}
