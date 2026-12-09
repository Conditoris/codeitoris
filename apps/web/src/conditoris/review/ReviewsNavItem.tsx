/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Badge } from "~/components/ui/badge";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { reviewApi } from "./reviewApi";

const POLL_MS = 60_000;

/** How many pull requests wait for the member's review. Null until known or while GitHub isn't set up. */
function useWaitingCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend for the sidebar's review count on a timer and on window focus.
  useEffect(() => {
    let active = true;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      reviewApi.waiting().then(
        (pulls) => active && setCount(pulls.length),
        // The Reviews page shows why; the sidebar just drops the count.
        () => active && setCount(null),
      );
    };
    check();
    const interval = window.setInterval(check, POLL_MS);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
    };
  }, []);
  return count;
}

/** The Reviews page's sidebar entry, with how many pull requests wait for the member. */
export function ReviewsNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname.startsWith("/reviews") });
  const waiting = useWaitingCount();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/reviews" });
        }}
      >
        <PullRequestGlyph.pullRequest aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Reviews</span>
        {waiting === null || waiting === 0 ? null : (
          <Badge variant="info" aria-label={`${waiting} waiting for your review`}>
            {waiting}
          </Badge>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
