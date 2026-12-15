/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import { useEffect, useState, type FormEvent } from "react";

import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SidebarInset } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { ensureLocalApi } from "~/localApi";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

import { codeitorisApi } from "./codeitorisApi";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { connectionPresentation, describeAge } from "./connectionPresentation";
import { cancelCodeitorisSignIn, startCodeitorisSignIn } from "./desktopSignIn";
import { CodeIntelSection } from "./codeIntel/CodeIntelSection";
import { ErrorReportsSection } from "./errorReporting/ErrorReportsSection";
import { SessionViewSection } from "./ide/SessionViewSection";
import { ServerProjectsList } from "./serverProjects/ServerProjectsList";
import { SetupRows } from "./setup/SetupRows";
import { setupRows } from "./setup/setupModel";
import { useSetupStore } from "./setup/setupStore";
import { StatusPill } from "./StatusPill";

function openInBrowser(url: string) {
  void ensureLocalApi().shell.openExternal(url);
}

function errorFor(
  actionError: { readonly action: string; readonly message: string } | null,
  action: string,
) {
  return actionError?.action === action ? actionError.message : null;
}

function BackendSection({ status }: { readonly status: CodeitorisStatus | null }) {
  const pending = useCodeitorisStatusStore((state) => state.pending);
  const actionError = useCodeitorisStatusStore((state) => state.actionError);
  const run = useCodeitorisStatusStore((state) => state.run);
  const refresh = useCodeitorisStatusStore((state) => state.refresh);
  const saved = status?.backendUrl ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;
  const saveError = errorFor(actionError, "backend");
  const reachability = status?.reachability ?? null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    const result = await run("backend", () =>
      codeitorisApi.setBackendUrl(trimmed === "" ? null : trimmed),
    );
    if (result !== null) setDraft(null);
  };

  return (
    <SettingsSection title="Backend">
      <SettingsRow
        title="Backend address"
        description={
          status?.backendUrl === null
            ? "Codeitoris works without a backend. Add your team's Conditoris backend to sign in and share sessions."
            : "The Conditoris backend this machine signs in to. Changing it signs this machine out."
        }
        control={
          <form className="flex w-full items-center gap-2" onSubmit={(event) => void save(event)}>
            <Input
              aria-label="Backend address"
              aria-invalid={saveError !== null}
              className="min-w-0 flex-1 sm:w-72"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://"
              value={value}
              disabled={status === null}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button
              type="submit"
              variant="outline"
              disabled={status === null || pending !== null || value.trim() === saved}
            >
              {pending === "backend" ? <Spinner /> : null}
              {value.trim() === "" && saved !== "" ? "Remove" : "Save"}
            </Button>
          </form>
        }
      />
      {saveError === null ? null : (
        <p role="alert" className="px-3 pb-3 text-sm text-destructive-foreground sm:px-4">
          {saveError}
        </p>
      )}
      {reachability?.reachable === false ? (
        <div className="px-3 pb-3 sm:px-4">
          <Alert variant="warning">
            <AlertTitle>The backend is not answering</AlertTitle>
            <AlertDescription>
              {reachability.message}{" "}
              {reachability.lastReachableAt === null
                ? "It has not answered since Codeitoris started."
                : `It last answered ${describeAge(reachability.lastReachableAt, Date.parse(reachability.checkedAt))}, so what this page shows may be out of date.`}
            </AlertDescription>
            <AlertAction>
              <Button
                size="compact"
                variant="outline"
                onClick={() => void refresh({ force: true })}
              >
                Try again
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}
    </SettingsSection>
  );
}

function AccountSection({ status }: { readonly status: CodeitorisStatus }) {
  const pending = useCodeitorisStatusStore((state) => state.pending);
  const actionError = useCodeitorisStatusStore((state) => state.actionError);
  const run = useCodeitorisStatusStore((state) => state.run);
  const { account, signIn } = status;

  const refresh = useCodeitorisStatusStore((state) => state.refresh);
  const startSignIn = () =>
    run("sign-in", () =>
      startCodeitorisSignIn({
        api: codeitorisApi,
        openInBrowser,
        onHandedOver: () => void refresh({ force: true }),
      }),
    );
  const actionMessage =
    errorFor(actionError, "sign-in") ??
    errorFor(actionError, "cancel") ??
    errorFor(actionError, "sign-out");

  let row;
  if (signIn.phase === "waiting") {
    row = (
      <SettingsRow
        title="Finish signing in in your browser"
        description="A browser tab opened on the Conditoris sign-in page. If you closed it, open it again."
        status={<Spinner aria-label="Waiting for the browser" />}
        control={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => openInBrowser(signIn.authorizeUrl)}>
              Open the browser again
            </Button>
            <Button
              variant="ghost"
              disabled={pending !== null}
              onClick={() => void run("cancel", () => cancelCodeitorisSignIn())}
            >
              Cancel
            </Button>
          </div>
        }
      />
    );
  } else if (signIn.phase === "exchanging") {
    row = (
      <SettingsRow
        title="Finishing sign-in"
        description="The browser handed over the sign-in. Codeitoris is getting a session from the backend."
        status={<Spinner aria-label="Signing in" />}
      />
    );
  } else if (account.state === "signed-in") {
    const member = account.session?.member.displayName;
    row = (
      <SettingsRow
        title={member === undefined ? "Signed in" : `Signed in as ${member}`}
        description={
          account.session === null
            ? "Claude sessions on this machine get the backend's tools."
            : `This machine is "${account.session.deviceLabel}". Claude sessions on it get the backend's tools.`
        }
        control={
          <Button
            variant="outline"
            disabled={pending !== null}
            onClick={() => void run("sign-out", codeitorisApi.signOut)}
          >
            {pending === "sign-out" ? <Spinner /> : null}
            Sign out
          </Button>
        }
      />
    );
  } else {
    row = (
      <SettingsRow
        title="Not signed in"
        description="Sign in with your Conditoris account in the browser. Nothing to copy or paste."
        control={
          <Button disabled={pending !== null} onClick={() => void startSignIn()}>
            {pending === "sign-in" ? <Spinner /> : null}
            Sign in
          </Button>
        }
      />
    );
  }

  return (
    <SettingsSection title="Account">
      {account.state === "signed-out" && account.endedReason !== null && signIn.phase === "idle" ? (
        <div className="px-3 pt-3 sm:px-4">
          <Alert variant="error">
            <AlertTitle>The backend signed this machine out</AlertTitle>
            <AlertDescription>
              {account.endedReason} Your threads and drafts are untouched. Sign in to reconnect.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      {signIn.phase === "failed" ? (
        <div className="px-3 pt-3 sm:px-4">
          <Alert variant="error">
            <AlertTitle>Sign-in did not finish</AlertTitle>
            <AlertDescription>{signIn.message}</AlertDescription>
            <AlertAction>
              <Button
                size="compact"
                variant="outline"
                disabled={pending !== null}
                onClick={() => void startSignIn()}
              >
                Try again
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : null}
      {row}
      {actionMessage === null ? null : (
        <p role="alert" className="px-3 pb-3 text-sm text-destructive-foreground sm:px-4">
          {actionMessage}
        </p>
      )}
    </SettingsSection>
  );
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function MachinesSection({ currentSessionId }: { readonly currentSessionId: string | null }) {
  const machines = useCodeitorisStatusStore((state) => state.machines);
  const loadMachines = useCodeitorisStatusStore((state) => state.loadMachines);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the backend's machine list through the proxy when the section opens; the parent remounts it for each session.
  useEffect(() => {
    void loadMachines();
  }, [loadMachines]);

  const revoke = async (id: string) => {
    setRevoking(id);
    setRevokeError(null);
    const failure = await codeitorisApi.revokeSession(id).then(
      () => null,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    setRevoking(null);
    if (failure !== null) setRevokeError(failure);
    await loadMachines();
  };

  return (
    <SettingsSection title="Signed-in machines">
      {machines.kind === "loading" ? (
        <div className="flex flex-col gap-2 p-3 sm:p-4" aria-busy="true">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
      ) : machines.kind === "failed" ? (
        <div className="p-3 sm:p-4">
          <Alert variant="warning">
            <AlertTitle>Could not load your machines</AlertTitle>
            <AlertDescription>{machines.message}</AlertDescription>
            <AlertAction>
              <Button size="compact" variant="outline" onClick={() => void loadMachines()}>
                Try again
              </Button>
            </AlertAction>
          </Alert>
        </div>
      ) : (
        <ul aria-label="Signed-in machines">
          {machines.sessions.map((session) => {
            const current = session.id === currentSessionId || session.current === true;
            return (
              <li key={session.id}>
                <SettingsRow
                  title={<span className="break-all">{session.deviceLabel}</span>}
                  description={`Signed in ${formatDate(session.createdAt)}. Last used ${formatDate(session.lastUsedAt)}.`}
                  control={
                    current ? (
                      <StatusPill tone="success" glyph="done" label="This machine" />
                    ) : (
                      <Button
                        variant="ghost-destructive"
                        disabled={revoking !== null}
                        aria-label={`Sign out ${session.deviceLabel}`}
                        onClick={() => void revoke(session.id)}
                      >
                        {revoking === session.id ? <Spinner /> : null}
                        Sign out
                      </Button>
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {revokeError === null ? null : (
        <p role="alert" className="px-3 pb-3 text-sm text-destructive-foreground sm:px-4">
          {revokeError}
        </p>
      )}
    </SettingsSection>
  );
}

function LoadingSections() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-5 w-32" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

function LinkedAccountsSection() {
  const rows = setupRows(useSetupStore((state) => state.progress));
  return (
    <SettingsSection title="Linked accounts">
      <div className="px-3 sm:px-4">
        <SetupRows rows={rows} />
      </div>
    </SettingsSection>
  );
}

function ServerProjectsSection() {
  return (
    <SettingsSection title="Servers on this machine">
      <div className="px-3 py-3 sm:px-4">
        <ServerProjectsList />
      </div>
    </SettingsSection>
  );
}

/** The Codeitoris page: the backend address, sign-in, linked accounts and this account's machines. */
export function CodeitorisPage() {
  const status = useCodeitorisStatusStore((state) => state.status);
  const loadError = useCodeitorisStatusStore((state) => state.loadError);
  const refresh = useCodeitorisStatusStore((state) => state.refresh);
  const pill = connectionPresentation(status, loadError);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server to probe the backend again when the page opens, instead of showing the cached result.
  useEffect(() => {
    void refresh({ force: true });
  }, [refresh]);

  return (
    <SidebarInset
      {...workspaceAreaProps("codeitoris", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel="Codeitoris breadcrumb">
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">Codeitoris</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          <StatusPill {...pill} role="status" aria-live="polite" />
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer className="gap-8">
            {loadError !== null ? (
              <Alert variant="warning">
                <AlertTitle>Codeitoris could not read its status</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
                <AlertAction>
                  <Button
                    size="compact"
                    variant="outline"
                    onClick={() => void refresh({ force: true })}
                  >
                    Try again
                  </Button>
                </AlertAction>
              </Alert>
            ) : null}
            {status === null && loadError === null ? <LoadingSections /> : null}
            {status === null ? null : <BackendSection status={status} />}
            <SessionViewSection />
            <ErrorReportsSection />
            <CodeIntelSection />
            {status !== null && status.backendUrl !== null ? (
              <AccountSection status={status} />
            ) : null}
            {status?.account.state === "signed-in" && status.reachability?.reachable !== false ? (
              <>
                <LinkedAccountsSection />
                <ServerProjectsSection />
                <MachinesSection
                  key={status.account.session?.id ?? "session"}
                  currentSessionId={status.account.session?.id ?? null}
                />
              </>
            ) : null}
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
    </SidebarInset>
  );
}
