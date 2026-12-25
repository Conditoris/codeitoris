/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  type AccountsView,
  MAX_INSTANCE_CAP,
  MIN_INSTANCE_CAP,
  type TestPilotStatus,
} from "@conditoris/client/testpilot";
import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { cn } from "~/lib/utils";

import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { messageOf } from "../useBackendData";
import { type SetupActionId, type SetupStep, setupSteps, type StepStatus } from "./setupModel";
import { testPilotApi } from "./testPilotApi";

const PILL: Record<
  StepStatus,
  Pick<Parameters<typeof StatusPill>[0], "tone" | "glyph" | "label">
> = {
  done: { tone: "success", glyph: "done", label: "Done" },
  todo: { tone: "neutral", glyph: "not-started", label: "To do" },
  next: { tone: "neutral", glyph: "not-started", label: "Next" },
  working: { tone: "info", glyph: "in-progress", label: "Working" },
  failed: { tone: "error", glyph: "attention", label: "Failed" },
};

const ACTIONS: Record<SetupActionId, () => Promise<TestPilotStatus>> = {
  "install-launcher": testPilotApi.installLauncher,
  "cancel-launcher": testPilotApi.cancelLauncherInstall,
  check: testPilotApi.checkPrism,
  install: testPilotApi.installPrism,
  "cancel-install": testPilotApi.cancelInstall,
  "sign-in": testPilotApi.signIn,
  "cancel-sign-in": testPilotApi.cancelSignIn,
  refresh: testPilotApi.refreshAccounts,
};

function StepRow({
  step,
  busy,
  onAction,
}: {
  readonly step: SetupStep;
  readonly busy: boolean;
  readonly onAction: (id: SetupActionId) => void;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t py-3 first:border-t-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn("font-medium text-sm", step.status === "next" && "text-muted-foreground")}
          >
            {step.title}
          </span>
          <StatusPill {...PILL[step.status]} />
        </div>
        <span className="text-muted-foreground text-sm">{step.explanation}</span>
        {step.progress === null ? null : (
          <div
            role="progressbar"
            aria-label="Prism download"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={step.progress}
            className="mt-1 h-1.5 w-full max-w-80 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full bg-primary" style={{ width: `${step.progress}%` }} />
          </div>
        )}
        {step.detail === null ? null : (
          <span
            role={step.status === "failed" ? "alert" : undefined}
            aria-live="polite"
            className={cn(
              "break-words text-xs",
              step.status === "failed" ? "text-destructive-foreground" : "text-muted-foreground",
            )}
          >
            {step.detail}
          </span>
        )}
      </div>
      {step.action === null ? null : (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onAction(step.action!.id)}
        >
          {busy ? <Spinner /> : null}
          {step.action.label}
        </Button>
      )}
    </li>
  );
}

function AccountList({ status }: { readonly status: TestPilotStatus }) {
  const accounts = status.accounts;
  if (accounts.state === "failed") {
    return (
      <p role="alert" className="text-destructive-foreground text-sm">
        {accounts.message}
      </p>
    );
  }
  if (accounts.state !== "loaded") return null;
  if (accounts.accounts.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No accounts yet. Sign in above, and the account shows here.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col">
        {accounts.accounts.map((account) => (
          <li key={account.uuid} className="flex items-baseline justify-between gap-3 py-1 text-sm">
            <span className="font-medium">{account.name}</span>
            <span className="text-muted-foreground text-xs">
              {account.microsoft ? "Microsoft" : "Offline, agents cannot use it"}
            </span>
          </li>
        ))}
      </ul>
      {accounts.reportError === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          The backend did not take the list: {accounts.reportError}
        </p>
      )}
    </div>
  );
}

function InstanceCap() {
  const [view, setView] = useState<AccountsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const action = useAction<"cap">();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the machine's cap from the backend when the setting shows.
  useEffect(() => {
    let stale = false;
    testPilotApi.accounts().then(
      (next) => {
        if (!stale) setView(next);
      },
      (cause: unknown) => {
        if (!stale) setError(messageOf(cause));
      },
    );
    return () => {
      stale = true;
    };
  }, []);

  const change = (next: number) => {
    if (view === null || next < MIN_INSTANCE_CAP || next > MAX_INSTANCE_CAP) return;
    void action
      .run("cap", () => testPilotApi.setInstanceCap(next))
      .then((machine) => {
        if (machine !== null) setView({ ...view, instanceCap: machine.instanceCap });
      });
  };

  const cap = view?.instanceCap ?? null;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span id="testpilot-cap-label" className="font-medium text-sm">
            Games at once on this machine
          </span>
          <span className="text-muted-foreground text-xs">
            Each one is a full game client. A start past this number waits for a free slot.
          </span>
        </div>
        <div role="group" aria-labelledby="testpilot-cap-label" className="flex items-center gap-1">
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="One fewer"
            disabled={cap === null || cap <= MIN_INSTANCE_CAP || action.pending !== null}
            onClick={() => cap !== null && change(cap - 1)}
          >
            −
          </Button>
          <output aria-live="polite" className="w-6 text-center text-sm tabular-nums">
            {cap ?? "–"}
          </output>
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="One more"
            disabled={cap === null || cap >= MAX_INSTANCE_CAP || action.pending !== null}
            onClick={() => cap !== null && change(cap + 1)}
          >
            +
          </Button>
        </div>
      </div>
      {(action.errorFor("cap") ?? error) === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {action.errorFor("cap") ?? error}
        </p>
      )}
    </div>
  );
}

/**
 * First run and settings: the launcher, Prism, the Microsoft sign-in, the accounts found, and how
 * many games may run here at once.
 */
export function TestPilotSetup({
  status,
  onStatus,
}: {
  readonly status: TestPilotStatus;
  readonly onStatus: (status: TestPilotStatus) => void;
}) {
  const action = useAction<SetupActionId>();
  const unknownPrism = status.launcherFound && status.prism.state === "unknown";

  const checked = useEffectEvent((next: TestPilotStatus) => onStatus(next));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the environment server to look for Prism the first time the steps show.
  useEffect(() => {
    if (unknownPrism) void testPilotApi.checkPrism().then(checked, () => undefined);
  }, [unknownPrism]);

  if (!status.platformSupported) {
    return (
      <p className="text-muted-foreground text-sm">
        TestPilot runs on Windows only for now. Open Codeitoris on a Windows machine to run game
        clients there.
      </p>
    );
  }

  const actionError = (Object.keys(ACTIONS) as Array<SetupActionId>)
    .map((id) => action.errorFor(id))
    .find((message) => message !== null);

  const run = (id: SetupActionId) => {
    void action.run(id, ACTIONS[id]).then((next) => {
      if (next !== null) onStatus(next);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col">
        {setupSteps(status).map((step) => (
          <StepRow
            key={step.id}
            step={step}
            busy={step.action !== null && action.pending === step.action.id}
            onAction={run}
          />
        ))}
      </ol>
      {actionError === undefined ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {actionError}
        </p>
      )}
      <section aria-label="Accounts" className="flex flex-col gap-2">
        <h3 className="font-medium text-sm">Accounts</h3>
        <AccountList status={status} />
      </section>
      <InstanceCap />
    </div>
  );
}
