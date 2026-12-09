/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { LinkIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { readSetupMemory, writeSetupMemory } from "./setupMemory";
import { isChecking, rememberRows, rowsToDo, setupRows, shouldShowStep } from "./setupModel";
import { useSetupPolling } from "./SetupRows";
import { useSetupStore } from "./setupStore";

/**
 * Opens the "Finish setting up" step after a sign-in when the step has never been shown on this
 * machine for this backend, or when a link that was done has gone. Skipped links don't reopen it.
 */
function useSetupStepAfterSignIn() {
  const navigate = useNavigate();
  const status = useCodeitorisStatusStore((state) => state.status);
  const refresh = useSetupStore((state) => state.refresh);
  const reset = useSetupStore((state) => state.reset);
  const signedIn = status === null ? null : status.account.state === "signed-in";
  const backendUrl = status?.backendUrl ?? null;
  // Null until the first status arrives, so opening the app signed in is not a sign-in.
  const wasSignedIn = useRef<boolean | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts to the sign-in finishing, which the status poll reports.
  useEffect(() => {
    if (signedIn === null) return;
    const was = wasSignedIn.current;
    wasSignedIn.current = signedIn;
    if (!signedIn || backendUrl === null) {
      if (was === true) reset();
      return;
    }
    if (was === true) return;
    const memory = readSetupMemory(backendUrl);
    if (was === null && memory !== null) return;

    let active = true;
    void refresh().then((progress) => {
      if (!active) return;
      const rows = setupRows(progress);
      if (shouldShowStep(memory, rows)) void navigate({ to: "/setup" });
      else if (!isChecking(rows)) writeSetupMemory(backendUrl, rememberRows(rows));
    });
    return () => {
      active = false;
    };
  }, [signedIn, backendUrl, refresh, reset, navigate]);
}

/**
 * The sidebar's reminder of links the member skipped, under the Codeitoris entry. It also opens
 * the step after sign-in, since the sidebar stays mounted on every page.
 */
export function SetupNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname === "/setup" });
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const rows = setupRows(useSetupStore((state) => state.progress));
  const left = rowsToDo(rows).length;
  useSetupStepAfterSignIn();
  useSetupPolling(signedIn, false);

  if (!signedIn || (left === 0 && !onPage)) return null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/setup" });
        }}
      >
        <LinkIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Finish setting up</span>
        {left === 0 ? null : <span className="text-muted-foreground text-xs">{left} left</span>}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
