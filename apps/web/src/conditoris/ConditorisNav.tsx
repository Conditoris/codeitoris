/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarMobile,
} from "~/components/ui/sidebar";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";

import { AskDialog } from "./ask/AskDialog";
import { useBoardFeed } from "./board/boardFeed";
import { BoardNavItem } from "./board/BoardNavItem";
import { codeitorisApi } from "./codeitorisApi";
import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { CodeitorisMark } from "./CodeitorisMark";
import { connectionPresentation, isSigningIn } from "./connectionPresentation";
import { DeployNavItem } from "./deploy/DeployNavItem";
import { IdeNavItem } from "./ide/IdeNavItem";
import { useStartOnIde } from "./ide/startPage";
import { ReviewsNavItem } from "./review/ReviewsNavItem";
import { latestNoticeTime, noticeToasts, sessionEndedNow } from "./signInNotices";
import { SetupNavItem } from "./setup/SetupNavItem";
import { StateNavItem } from "./state/StateNavItem";
import { StatusPill } from "./StatusPill";

const IDLE_POLL_MS = 60_000;
// The browser hands back the code within seconds of the person approving it.
const SIGN_IN_POLL_MS = 1_500;
const NOTICE_POLL_MS = 5 * 60_000;

// Notices already shown this run, so a refocus before the backend marks them read can't repeat one.
const shownNotices = new Set<string>();

function formatNoticeTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function useStatusPolling() {
  const signingIn = useCodeitorisStatusStore((state) => isSigningIn(state.status));
  const refresh = useCodeitorisStatusStore((state) => state.refresh);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the server's Codeitoris status on a timer and on window focus while the sidebar is mounted.
  useEffect(() => {
    void refresh();
    const interval = window.setInterval(
      () => {
        if (document.visibilityState === "visible") void refresh();
      },
      signingIn ? SIGN_IN_POLL_MS : IDLE_POLL_MS,
    );
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [signingIn, refresh]);
}

function useSignInNotices(signedIn: boolean, openPage: () => void) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend for new sign-ins on a timer and on window focus, and shows each as a toast.
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const check = () => {
      codeitorisApi.notices().then(
        (notices) => {
          if (!active) return;
          for (const toast of noticeToasts(notices, shownNotices, formatNoticeTime)) {
            shownNotices.add(toast.id);
            toastManager.add(
              stackedThreadToast({
                type: "info",
                title: toast.title,
                description: toast.description,
                timeout: 0,
                actionProps: { children: "Review machines", onClick: openPage },
              }),
            );
          }
          const through = latestNoticeTime(notices);
          if (through !== null) void codeitorisApi.markNoticesSeen(through).catch(() => undefined);
        },
        // The status poll reports an unreachable backend; a missed notice comes on the next check.
        () => undefined,
      );
    };
    check();
    const interval = window.setInterval(check, NOTICE_POLL_MS);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
    };
  }, [signedIn, openPage]);
}

/**
 * The Conditoris sidebar entries, plus what must run on every page: sign-out notices, the ask
 * dialog and its shortcut, and the move to the IDE page when the app opens on its start page.
 */
export function ConditorisNav() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname === "/codeitoris" });
  const status = useCodeitorisStatusStore((state) => state.status);
  const loadError = useCodeitorisStatusStore((state) => state.loadError);
  const previous = useRef(status);
  const pill = connectionPresentation(status, loadError);

  const openPage = () => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/codeitoris" });
  };

  useStatusPolling();
  useSignInNotices(status?.account.state === "signed-in", openPage);
  useBoardFeed(status?.account.state === "signed-in");
  useStartOnIde();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- shows an imperative toast when the backend ends this machine's session.
  useEffect(() => {
    const ended = sessionEndedNow(previous.current, status);
    previous.current = status;
    if (ended === null) return;
    toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: "Codeitoris signed this machine out",
        description: `${ended} Your threads and drafts are untouched.`,
        timeout: 0,
        actionProps: { children: "Sign in", onClick: openPage },
      }),
    );
  }, [status, openPage]);

  return (
    <SidebarGroup>
      <SidebarMenu>
        <IdeNavItem />
        {status?.account.state === "signed-in" ? (
          <>
            <BoardNavItem />
            <StateNavItem />
            <DeployNavItem />
            <ReviewsNavItem />
          </>
        ) : null}
        <SidebarMenuItem>
          <SidebarMenuButton isActive={onPage} onClick={openPage}>
            <CodeitorisMark aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Codeitoris</span>
            <StatusPill {...pill} />
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SetupNavItem />
      </SidebarMenu>
      <AskDialog />
    </SidebarGroup>
  );
}
