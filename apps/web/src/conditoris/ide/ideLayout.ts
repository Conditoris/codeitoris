import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export type SessionGrouping = "network" | "status" | "ticket";
export type DrawerTab = "chat" | "terminal" | "testpilot";

/** The IDE page's columns and drawer, kept per person on this machine. */
const IdeLayout = Schema.Struct({
  sessionsWidth: Schema.Number,
  sessionsOpen: Schema.Boolean,
  treeWidth: Schema.Number,
  treeOpen: Schema.Boolean,
  /** Share of the viewer column the drawer takes, from 0.15 to 0.9. */
  drawerShare: Schema.Number,
  drawerOpen: Schema.Boolean,
  drawerTab: Schema.Literals(["chat", "terminal", "testpilot"]),
  grouping: Schema.Literals(["network", "status", "ticket"]),
  changedOnly: Schema.Boolean,
});
export type IdeLayout = typeof IdeLayout.Type;

const DEFAULT_LAYOUT: IdeLayout = {
  sessionsWidth: 260,
  sessionsOpen: true,
  treeWidth: 260,
  treeOpen: true,
  drawerShare: 0.35,
  drawerOpen: true,
  drawerTab: "chat",
  grouping: "network",
  changedOnly: false,
};

export const SESSIONS_WIDTH = { min: 200, max: 420 } as const;
export const TREE_WIDTH = { min: 180, max: 520 } as const;
export const DRAWER_SHARE = { min: 0.15, max: 0.9 } as const;

const clamp = (value: number, range: { readonly min: number; readonly max: number }) =>
  Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.min;

/** A stored layout within bounds, whatever an older version or a hand edit left in storage. */
export function clampLayout(stored: Partial<IdeLayout>): IdeLayout {
  const layout = { ...DEFAULT_LAYOUT, ...stored };
  return {
    ...layout,
    sessionsWidth: clamp(layout.sessionsWidth, SESSIONS_WIDTH),
    treeWidth: clamp(layout.treeWidth, TREE_WIDTH),
    drawerShare: clamp(layout.drawerShare, DRAWER_SHARE),
  };
}

export function useIdeLayout() {
  const [stored, setStored] = useLocalStorage("codeitoris.ideLayout", DEFAULT_LAYOUT, IdeLayout);
  const layout = clampLayout(stored);
  const update = (change: Partial<IdeLayout>) => {
    setStored((current) => clampLayout({ ...current, ...change }));
  };
  // A drag handler outlives the render it started in, so it adds to the stored size,
  // never to a size it captured.
  const resize = (size: "sessionsWidth" | "treeWidth" | "drawerShare", delta: number) => {
    setStored((current) => {
      const layout = clampLayout(current);
      return clampLayout({ ...layout, [size]: layout[size] + delta });
    });
  };
  return { layout, update, resize };
}
