import { useLocation, useNavigate } from "@tanstack/react-router";
import { PanelsTopLeftIcon } from "lucide-react";

import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

/** The IDE page's sidebar entry. */
export function IdeNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname === "/ide" });
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to: "/ide" });
        }}
      >
        <PanelsTopLeftIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">IDE</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
