/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { SidebarInset } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import type { TabbedPage } from "./pagePaths";
import { PageTabs } from "./PageTabs";
import type { BackendData } from "./useBackendData";

/** The frame of a page that shows the team's data from the backend. */
export function ConditorisPageShell({
  area,
  title,
  tabs,
  actions,
  children,
}: {
  readonly area: string;
  readonly title: string;
  readonly tabs?: TabbedPage;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <SidebarInset
      {...workspaceAreaProps(area, 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="relative bg-background">
          <WorkspaceBreadcrumb ariaLabel={`${title} breadcrumb`}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{title}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {tabs === undefined ? null : <PageTabs page={tabs} />}
          {actions}
        </WorkspacePageHeader>
        <SignedInGate>{children}</SignedInGate>
      </div>
    </SidebarInset>
  );
}

/** These pages read the backend as the signed-in member, so they need a session first. */
function SignedInGate({ children }: { readonly children: ReactNode }) {
  const account = useCodeitorisStatusStore((state) => state.status?.account.state ?? null);
  if (account === null || account === "signed-in") return children;
  return (
    <div className="mx-auto w-full max-w-xl p-6">
      <Alert variant="info">
        <AlertTitle>Sign in to see this page</AlertTitle>
        <AlertDescription>
          {account === "no-backend"
            ? "This page shows your team's data from a Conditoris backend, and none is set up yet."
            : "This page shows your team's data from the Conditoris backend, and this machine is signed out."}
        </AlertDescription>
        <AlertAction>
          <Button size="compact" variant="outline" render={<Link to="/codeitoris" />}>
            Open Codeitoris settings
          </Button>
        </AlertAction>
      </Alert>
    </div>
  );
}

export function LoadingRows() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

/** A failed first load, or the note that the data on show is from an earlier load. */
export function LoadProblem({
  state,
  what,
  onRetry,
}: {
  readonly state: BackendData<unknown>;
  readonly what: string;
  readonly onRetry: () => void;
}) {
  if (state.kind === "loading") return null;
  if (state.kind === "loaded" && state.staleBecause === null) return null;
  const stale = state.kind === "loaded";
  return (
    <Alert variant="warning">
      <AlertTitle>
        {stale ? `Showing ${what} from before the last refresh` : `Could not load ${what}`}
      </AlertTitle>
      <AlertDescription>{stale ? state.staleBecause : state.message}</AlertDescription>
      <AlertAction>
        <Button size="compact" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
