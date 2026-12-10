import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ accessCalls: 0, capability: "deploy" as "view" | "deploy" }));

vi.mock(import("../memberAccess"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    loadMemberAccess: async () => {
      state.accessCalls += 1;
      const networks = [{ slug: "north", displayName: "North", capability: state.capability }];
      return { access: actual.memberAccess(networks, []), networks, projects: [] };
    },
  };
});
vi.mock(import("./deployApi"), async (original) => ({
  ...(await original()),
  DEPLOY_PAGES_ON: true,
  deployApi: { actions: async () => [] } as never,
}));

import { DEPLOYER_RECHECK_MS, usePendingActionsStore } from "./pendingActionsStore";

function reset(capability: "view" | "deploy") {
  state.accessCalls = 0;
  state.capability = capability;
  usePendingActionsStore.setState({
    actions: null,
    deployer: null,
    deployerCheckedAt: 0,
    loadError: null,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("whether the member can deploy", () => {
  it("asks once, then again after a few minutes", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    reset("deploy");
    const { load } = usePendingActionsStore.getState();
    await load();
    await load();
    expect(state.accessCalls).toBe(1);
    expect(usePendingActionsStore.getState().deployer).toBe(true);

    state.capability = "view";
    vi.setSystemTime(1_000_000 + DEPLOYER_RECHECK_MS);
    await load();
    expect(state.accessCalls).toBe(2);
    expect(usePendingActionsStore.getState().deployer).toBe(false);
    expect(usePendingActionsStore.getState().actions).toBeNull();
  });

  it("asks again at once when told to, as after a 403", async () => {
    reset("deploy");
    await usePendingActionsStore.getState().load();
    state.capability = "view";
    await usePendingActionsStore.getState().recheckDeployer();
    expect(state.accessCalls).toBe(2);
    expect(usePendingActionsStore.getState().deployer).toBe(false);
  });
});
