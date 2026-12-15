import { describe, expect, it, vi } from "vite-plus/test";

const answers = vi.hoisted(() => ({ release: () => {} }));

vi.mock(import("./setupApi"), () => ({
  setupApi: {
    gitHub: () =>
      new Promise((resolve) => {
        answers.release = () => resolve({ state: "not-linked" });
      }),
    linear: async () => ({ state: "not-linked", tickets: [] }),
  } as never,
}));

import { CHECKING, useSetupStore } from "./setupStore";

describe("useSetupStore", () => {
  it("drops an answer that a reset overtook", async () => {
    const pending = useSetupStore.getState().refresh();
    useSetupStore.getState().reset();
    answers.release();

    expect(await pending).toBe(CHECKING);
    expect(useSetupStore.getState().progress).toBe(CHECKING);
  });
});
