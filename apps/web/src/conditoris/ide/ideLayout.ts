import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export type DrawerTab = "chat" | "terminal" | "testpilot";

const TreeMode = Schema.Literals(["all", "changes", "live"]);
/** What the file tree shows: every file, the changed ones, or the ones agents are on now. */
export type TreeMode = typeof TreeMode.Type;

/** The IDE page's columns and drawer, kept per person on this machine. */
const IdeLayout = Schema.Struct({
  treeWidth: Schema.Number,
  treeOpen: Schema.Boolean,
  /** Share of the viewer column the drawer takes, from 0.15 to 0.9. */
  drawerShare: Schema.Number,
  drawerOpen: Schema.Boolean,
  drawerTab: Schema.Literals(["chat", "terminal", "testpilot"]),
  // Layouts stored before the tree had modes hold this switch instead of treeMode.
  changedOnly: Schema.optionalKey(Schema.Boolean),
  treeMode: Schema.optionalKey(TreeMode),
  // Optional, so a layout stored before the agent list existed still decodes.
  agentsOpen: Schema.optionalKey(Schema.Boolean),
});
type IdeLayout = typeof IdeLayout.Type;

const DEFAULT_LAYOUT: IdeLayout = {
  treeWidth: 260,
  treeOpen: true,
  drawerShare: 0.35,
  drawerOpen: true,
  drawerTab: "chat",
  treeMode: "all",
  agentsOpen: true,
};

export const TREE_WIDTH = { min: 180, max: 520 } as const;
export const DRAWER_SHARE = { min: 0.15, max: 0.9 } as const;

const clamp = (value: number, range: { readonly min: number; readonly max: number }) =>
  Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.min;

/** A stored layout within bounds, whatever an older version or a hand edit left in storage. */
export function clampLayout(
  stored: Partial<IdeLayout>,
): Omit<IdeLayout, "changedOnly" | "treeMode"> & { readonly treeMode: TreeMode } {
  const layout = { ...DEFAULT_LAYOUT, ...stored };
  return {
    treeWidth: clamp(layout.treeWidth, TREE_WIDTH),
    treeOpen: layout.treeOpen,
    drawerShare: clamp(layout.drawerShare, DRAWER_SHARE),
    drawerOpen: layout.drawerOpen,
    drawerTab: layout.drawerTab,
    treeMode: stored.treeMode ?? (stored.changedOnly === true ? "changes" : "all"),
    agentsOpen: layout.agentsOpen ?? true,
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
  const resize = (size: "treeWidth" | "drawerShare", delta: number) => {
    setStored((current) => {
      const layout = clampLayout(current);
      return clampLayout({ ...layout, [size]: layout[size] + delta });
    });
  };
  return { layout, update, resize };
}
