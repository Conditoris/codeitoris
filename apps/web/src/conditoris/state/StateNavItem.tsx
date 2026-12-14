/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ActivityIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { useNow } from "../board/useNow";
import { useActionsToConfirm } from "../deploy/pendingActionsStore";

const ON_PAGE = /^\/(?:state|deploy)(?:\/|$)/u;

/** The State page's sidebar entry, with what waits for the member's approval. */
export function StateNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => ON_PAGE.test(location.pathname) });
  const waiting = useActionsToConfirm(useNow()).length;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/state" });
        }}
      >
        <ActivityIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">State</span>
        {waiting === 0 ? null : (
          <Badge variant="warning" aria-label={`${waiting} waiting for your approval`}>
            {waiting}
          </Badge>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
