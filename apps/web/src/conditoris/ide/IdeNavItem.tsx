import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { PanelsTopLeftIcon } from "lucide-react";

import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { IDE_PATH } from "./ideThread";

/** The IDE page's sidebar entry. From a thread in the chat view, it opens that thread there. */
export function IdeNavItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({ select: (location) => location.pathname === IDE_PATH });
  const { environmentId, threadId } = useParams({ strict: false });
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({
            to: IDE_PATH,
            search:
              environmentId === undefined || threadId === undefined
                ? {}
                : { env: environmentId, thread: threadId },
          });
        }}
      >
        <PanelsTopLeftIcon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">IDE</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
