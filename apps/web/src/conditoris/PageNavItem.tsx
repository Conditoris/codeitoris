import { type LinkProps, useLocation, useNavigate } from "@tanstack/react-router";
import type { ComponentProps, ComponentType } from "react";

import { Badge } from "~/components/ui/badge";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

import { isUnder } from "./pagePaths";

/** A page's sidebar entry, with a count of what waits there when there is any. */
export function PageNavItem({
  to,
  paths = [to],
  label,
  Icon,
  count = null,
  countLabel,
  countVariant = "info",
}: {
  readonly to: NonNullable<LinkProps["to"]>;
  /** Every path the entry stands for, when its page has more than one tab. */
  readonly paths?: ReadonlyArray<string>;
  readonly label: string;
  readonly Icon: ComponentType<{ readonly "aria-hidden"?: "true" }>;
  readonly count?: number | null;
  readonly countLabel?: string;
  readonly countVariant?: ComponentProps<typeof Badge>["variant"];
}) {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const onPage = useLocation({
    select: (location) => paths.some((path) => isUnder(location.pathname, path)),
  });

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={onPage}
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void navigate({ to });
        }}
      >
        <Icon aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count === null || count === 0 ? null : (
          <Badge variant={countVariant} aria-label={countLabel} title={countLabel}>
            {count}
          </Badge>
        )}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
