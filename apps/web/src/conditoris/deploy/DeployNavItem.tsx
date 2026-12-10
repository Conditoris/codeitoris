/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { RocketIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { useNow } from "../board/useNow";
import { needsYou } from "./deployModel";
import { usePendingActionsStore } from "./pendingActionsStore";

/** The Deploy tab's sidebar entry, shown only to members with `deploy` on a network. */
export function DeployNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname.startsWith("/deploy") });
  const deployer = usePendingActionsStore((state) => state.deployer);
  const actions = usePendingActionsStore((state) => state.actions);
  const now = useNow();
  const waiting = needsYou(actions ?? [], now).length;
  if (deployer !== true) return null;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/deploy" });
        }}
      >
        <RocketIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Deploy</span>
        {waiting === 0 ? null : (
          <Badge variant="warning" aria-label={`${waiting} to confirm`}>
            {waiting}
          </Badge>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
