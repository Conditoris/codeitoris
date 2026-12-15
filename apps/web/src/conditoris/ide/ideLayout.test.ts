import { describe, expect, it } from "vite-plus/test";

import { clampLayout, DRAWER_SHARE, TREE_WIDTH } from "./ideLayout";

describe("IDE layout", () => {
  it("pulls stored sizes back within bounds", () => {
    const layout = clampLayout({ treeWidth: 5000, drawerShare: 0 });
    expect(layout.treeWidth).toBe(TREE_WIDTH.max);
    expect(layout.drawerShare).toBe(DRAWER_SHARE.min);
  });

  it("replaces sizes that are not numbers", () => {
    expect(clampLayout({ drawerShare: Number.NaN }).drawerShare).toBe(DRAWER_SHARE.min);
  });

  it("fills what an older layout did not store, and drops what it no longer uses", () => {
    const layout = clampLayout({ sessionsWidth: 300 } as never);
    expect(layout.treeOpen).toBe(true);
    expect(layout.agentsOpen).toBe(true);
    expect(layout).not.toHaveProperty("sessionsWidth");
  });

  it("turns the old changed-only switch into a tree mode", () => {
    expect(clampLayout({ changedOnly: true }).treeMode).toBe("changes");
    expect(clampLayout({ changedOnly: false }).treeMode).toBe("all");
    expect(clampLayout({ changedOnly: true, treeMode: "live" }).treeMode).toBe("live");
    expect(clampLayout({ changedOnly: true })).not.toHaveProperty("changedOnly");
  });
});
