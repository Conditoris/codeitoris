/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useLocation, useNavigate } from "@tanstack/react-router";
import { BookOpenIcon, LinkIcon, ServerIcon, TicketIcon, ZapIcon } from "lucide-react";

import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarMobile,
} from "~/components/ui/sidebar";

import { useCodeitorisStatusStore } from "./codeitorisStatusStore";

const PAGES = [
  { to: "/tickets", label: "Tickets", Icon: TicketIcon },
  { to: "/learnings", label: "Learnings", Icon: BookOpenIcon },
  { to: "/skills", label: "Skills", Icon: ZapIcon },
  { to: "/dev-servers", label: "Dev servers", Icon: ServerIcon },
  { to: "/summaries", label: "Summaries", Icon: LinkIcon },
] as const;

/** The team pages that read the backend. Hidden until this machine is signed in. */
export function ConditorisPagesNav() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const pathname = useLocation({ select: (location) => location.pathname });
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  if (!signedIn) return null;

  return (
    <SidebarGroup>
      <SidebarMenu>
        {PAGES.map(({ to, label, Icon }) => (
          <SidebarMenuItem key={to}>
            <SidebarMenuButton
              isActive={pathname === to || pathname.startsWith(`${to}/`)}
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                void navigate({ to });
              }}
            >
              <Icon aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
