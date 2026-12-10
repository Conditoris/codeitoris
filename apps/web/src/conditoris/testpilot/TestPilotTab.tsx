/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { Spinner } from "~/components/ui/spinner";
import { OwnerWindowContext } from "~/lib/ownerWindow";

import { type LiveTarget, liveTargets } from "./liveState";
import { LiveScreen, TargetPicker } from "./LiveScreen";
import { closeLivePopout, type LivePopout, openLivePopout, useLivePopoutStore } from "./popout";
import { isSetUp } from "./setupModel";
import { TestPilotSetup } from "./TestPilotSetup";
import { useLiveClients, useTestPilotStatus } from "./useTestPilotData";

/** The clients this member can watch, with the one asked for or else the first. */
function useTargets(wanted: string | null) {
  const { status, error, set } = useTestPilotStatus();
  const { live } = useLiveClients();
  const targets = status === null ? [] : liveTargets(status.instances, live);
  const target = targets.find((candidate) => candidate.key === wanted) ?? targets[0] ?? null;
  return { status, error, set, targets, target, loaded: status !== null && live !== null };
}

/** The drawer's TestPilot tab: first-run steps until they are done, then the live view. */
export function TestPilotTab() {
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const { status, error, set, targets, target } = useTargets(selected);
  const popout = useLivePopoutStore((state) => state.popout);

  if (status === null) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-muted-foreground text-sm">
        {error === null ? <Spinner /> : null}
        {error ?? "Loading TestPilot."}
      </div>
    );
  }

  const setUp = isSetUp(status);
  if (settings || (!setUp && target === null)) {
    return (
      <div className="scrollbar-gutter-both h-full overflow-y-auto p-3">
        <div className="mx-auto flex max-w-xl flex-col gap-3">
          <p className="text-muted-foreground text-sm">
            Agents test in game through TestPilot, with your own Minecraft account on this machine.
          </p>
          <TestPilotSetup status={status} onStatus={set} />
          {targets.length > 0 || setUp ? (
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setSettings(false)}
            >
              Back to the live view
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex min-w-0 items-center gap-2">
        {target === null ? null : (
          <TargetPicker targets={targets} selected={target.key} onSelect={setSelected} />
        )}
        <span className="flex-1" />
        {target === null ? null : (
          <Button size="xs" variant="ghost" onClick={() => void openLivePopout(target.key)}>
            Pop out
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => setSettings(true)}>
          {setUp ? "Accounts and settings" : "Set up TestPilot"}
        </Button>
      </div>
      {target === null ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>No game running</EmptyTitle>
            <EmptyDescription>
              A game starts here when an agent tests in game. Teammates' games show here while you
              may see their sessions.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : popout !== null ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>The live view is in its own window</EmptyTitle>
          </EmptyHeader>
          <div className="flex justify-center gap-2">
            <Button size="sm" onClick={closeLivePopout}>
              Bring back here
            </Button>
            <Button size="sm" variant="outline" onClick={() => popout.window.focus()}>
              Show window
            </Button>
          </div>
        </Empty>
      ) : (
        <LiveScreen key={target.key} target={target} />
      )}
    </div>
  );
}

function PopoutContent({ popout }: { readonly popout: LivePopout }) {
  const { targets, target, loaded } = useTargets(popout.target);
  const shown: LiveTarget | null =
    targets.find((candidate) => candidate.key === popout.target) ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the native window once its client has stopped.
  useEffect(() => {
    if (loaded && shown === null) closeLivePopout();
  }, [loaded, shown]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape in the pop-out's own document closes it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeLivePopout();
    };
    popout.window.addEventListener("keydown", onKey);
    return () => popout.window.removeEventListener("keydown", onKey);
  }, [popout.window]);

  return (
    <div className="flex h-dvh min-h-0 flex-col gap-2 bg-background p-3 text-foreground">
      <div className="flex min-w-0 items-center gap-2">
        {target === null ? null : (
          <TargetPicker
            targets={targets}
            selected={target.key}
            onSelect={(key) => useLivePopoutStore.setState({ popout: { ...popout, target: key } })}
          />
        )}
        <span className="flex-1" />
        <Button size="xs" variant="ghost" onClick={closeLivePopout} aria-keyshortcuts="Escape">
          Back to the drawer
        </Button>
      </div>
      {shown === null ? (
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          {loaded ? "This game has stopped." : "Loading."}
        </div>
      ) : (
        <LiveScreen key={shown.key} target={shown} />
      )}
    </div>
  );
}

/** Draws the TestPilot pop-out into its window. Mounted with the IDE page, so tab changes keep it. */
export function TestPilotPopoutHost() {
  const popout = useLivePopoutStore((state) => state.popout);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the native window when the IDE page unmounts.
  useEffect(() => closeLivePopout, []);
  if (popout === null) return null;
  return createPortal(
    <OwnerWindowContext value={popout.window}>
      <PortalContainerContext value={popout.popups}>
        <PopoutContent popout={popout} />
      </PortalContainerContext>
    </OwnerWindowContext>,
    popout.container,
  );
}
