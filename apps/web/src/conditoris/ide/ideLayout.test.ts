import { describe, expect, it } from "vite-plus/test";

import { clampLayout, DRAWER_SHARE, SESSIONS_WIDTH, TREE_WIDTH } from "./ideLayout";

describe("IDE layout", () => {
  it("pulls stored sizes back within bounds", () => {
    const layout = clampLayout({ sessionsWidth: 5000, treeWidth: 10, drawerShare: 0 });
    expect(layout.sessionsWidth).toBe(SESSIONS_WIDTH.max);
    expect(layout.treeWidth).toBe(TREE_WIDTH.min);
    expect(layout.drawerShare).toBe(DRAWER_SHARE.min);
  });

  it("replaces sizes that are not numbers", () => {
    expect(clampLayout({ drawerShare: Number.NaN }).drawerShare).toBe(DRAWER_SHARE.min);
  });

  it("fills what an older layout did not store", () => {
    expect(clampLayout({}).sessionsOpen).toBe(true);
  });
});
