/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
/** Whether `pathname` is `path` or a page below it. */
export const isUnder = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

// Each tab keeps its own route, so links made before the pages were joined still open.
export const PAGE_TABS = {
  team: [
    { to: "/board", label: "Tasks" },
    { to: "/summaries", label: "Summaries" },
  ],
  knowledge: [
    { to: "/learnings", label: "Learnings" },
    { to: "/skills", label: "Skills" },
  ],
} as const;

export type TabbedPage = keyof typeof PAGE_TABS;

export const tabPaths = (page: TabbedPage): ReadonlyArray<string> =>
  PAGE_TABS[page].map((tab) => tab.to);
