/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useNavigate } from "@tanstack/react-router";

import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ConditorisPageShell } from "../ConditorisPageShell";
import { ServerProjectsList } from "../serverProjects/ServerProjectsList";
import { setupAccountOf, writeSetupMemory } from "./setupMemory";
import { bothLoaded, rememberRows, rowsToDo, setupRows } from "./setupModel";
import { SetupRows } from "./SetupRows";
import { useSetupStore } from "./setupStore";

/**
 * The "Finish setting up" step after sign-in: link GitHub, authorise the App, link Linear. Each
 * row ticks itself while the page is open; skipping leaves a reminder in the sidebar.
 */
export function SetupPage() {
  const navigate = useNavigate();
  const account = setupAccountOf(useCodeitorisStatusStore((state) => state.status));
  const progress = useSetupStore((state) => state.progress);
  const rows = setupRows(progress);
  const left = rowsToDo(rows).length;

  const close = () => {
    // A check that failed says nothing about what is done, so it must not become the memory.
    if (account !== null && bothLoaded(progress)) writeSetupMemory(account, rememberRows(rows));
    void navigate({ to: "/" });
  };

  return (
    <ConditorisPageShell area="setup" title="Finish setting up">
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer className="gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-semibold text-xl">Link your accounts</h2>
            <p className="text-muted-foreground text-sm">
              Each opens the Conditoris dashboard or GitHub in your browser. Come back here when
              you're done there.
            </p>
          </div>
          <SetupRows rows={rows} pollFast />
          <ServerProjectsList
            heading={<h2 className="mt-2 font-semibold text-xl">Servers on this machine</h2>}
          />
          <div className="flex items-center justify-end gap-2 border-t pt-4">
            {left === 0 ? (
              <Button onClick={close}>Continue</Button>
            ) : (
              <Button variant="ghost" onClick={close}>
                Skip for now
              </Button>
            )}
          </div>
          {left === 0 ? null : (
            <p className="text-muted-foreground text-xs">
              You can finish later from Finish setting up in the sidebar.
            </p>
          )}
        </WorkspacePageContainer>
      </ScrollArea>
    </ConditorisPageShell>
  );
}
