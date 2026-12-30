/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { BookOpenIcon, ServerIcon } from "lucide-react";

import { SidebarGroup, SidebarMenu } from "~/components/ui/sidebar";

import { useCodeitorisStatusStore } from "./codeitorisStatusStore";
import { InboxNavItem } from "./inbox/InboxNavItem";
import { PageNavItem } from "./PageNavItem";
import { tabPaths } from "./pagePaths";
import { TicketsNavItem } from "./tickets/TicketsNavItem";

/** The team pages that read the backend. Hidden until this machine is signed in. */
export function ConditorisPagesNav() {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  if (!signedIn) return null;

  return (
    <SidebarGroup>
      <SidebarMenu>
        <InboxNavItem />
        <TicketsNavItem />
        <PageNavItem
          to="/learnings"
          paths={tabPaths("knowledge")}
          label="Knowledge"
          Icon={BookOpenIcon}
        />
        <PageNavItem to="/dev-servers" label="Dev servers" Icon={ServerIcon} />
      </SidebarMenu>
    </SidebarGroup>
  );
}
