/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link, useLocation } from "@tanstack/react-router";

import { cn } from "~/lib/utils";

import { isUnder, PAGE_TABS, type TabbedPage } from "./pagePaths";

/** The tabs in the header of a page made of several routes. */
export function PageTabs({ page }: { readonly page: TabbedPage }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <nav
      aria-label={page === "team" ? "Team" : "Knowledge"}
      className="flex shrink-0 gap-0.5 rounded-lg bg-input/40 p-0.5"
    >
      {PAGE_TABS[page].map((tab) => {
        const current = isUnder(pathname, tab.to);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            aria-current={current ? "page" : undefined}
            className={cn(
              "flex h-6 items-center rounded-md px-2.5 font-medium text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              current
                ? "bg-background text-foreground shadow-xs/10 dark:bg-input/72"
                : "text-muted-foreground hover:bg-background/55 hover:text-foreground dark:hover:bg-input/32",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
