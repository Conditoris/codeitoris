/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { LayoutGridIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { useBoardStore } from "./boardStore";

/** The Board's sidebar entry, with how many questions and handoffs wait on the person. */
export function BoardNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname === "/board" });
  const waiting = useBoardStore((state) => state.board?.waiting.length ?? 0);

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/board" });
        }}
      >
        <LayoutGridIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Board</span>
        {waiting > 0 ? (
          <Badge variant="warning" aria-label={`${waiting} waiting on you`}>
            {waiting}
          </Badge>
        ) : null}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
