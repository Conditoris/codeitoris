/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { LinkIcon } from "lucide-react";
import { useEffect, useRef } from "react";

import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { readSetupMemory, writeSetupMemory } from "./setupMemory";
import { bothLoaded, rememberRows, rowsToDo, setupRows, shouldShowStep } from "./setupModel";
import { useSetupPolling } from "./SetupRows";
import { useSetupStore } from "./setupStore";

/**
 * Opens the "Finish setting up" step right after a sign-in when this machine has never shown it to
 * this member, or when a link that was done has gone (PLAN section 4). Opening the app already
 * signed in counts as that first sign-in only while this machine has no memory for the member.
 * Skipped links never reopen it.
 */
function useSetupStepAfterSignIn() {
  const navigate = useNavigate();
  const status = useCodeitorisStatusStore((state) => state.status);
  const refresh = useSetupStore((state) => state.refresh);
  const reset = useSetupStore((state) => state.reset);
  const signedIn = status?.account.state === "signed-in";
  const backendUrl = status?.backendUrl ?? null;
  const memberId =
    status?.account.state === "signed-in" ? (status.account.session?.member.id ?? null) : null;
  // The member is known only once the backend has answered; until then nothing has changed yet.
  const settled = status !== null && !(signedIn && memberId === null);
  // Undefined until the first settled status, so the app opening is told apart from a sign-in.
  const lastAccount = useRef<string | null | undefined>(undefined);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts to the sign-in finishing, which the status poll reports.
  useEffect(() => {
    if (!settled) return;
    const account = backendUrl !== null && memberId !== null ? { backendUrl, memberId } : null;
    const key = account === null ? null : `${account.backendUrl}#${account.memberId}`;
    const previous = lastAccount.current;
    lastAccount.current = key;
    if (previous === key) return;
    if (previous != null) reset();
    if (account === null) return;
    const memory = readSetupMemory(account);
    const openedSignedIn = previous === undefined;

    let active = true;
    void refresh().then((progress) => {
      if (!active || !bothLoaded(progress)) return;
      if (openedSignedIn && memory !== null) return;
      const rows = setupRows(progress);
      if (shouldShowStep(memory, rows)) void navigate({ to: "/setup" });
      else writeSetupMemory(account, rememberRows(rows));
    });
    return () => {
      active = false;
    };
  }, [settled, backendUrl, memberId, refresh, reset, navigate]);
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
  // A skipped link stays left; reading it again when the member comes back is enough to tick it.
  useSetupPolling(signedIn && left > 0 && !onPage, null);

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
