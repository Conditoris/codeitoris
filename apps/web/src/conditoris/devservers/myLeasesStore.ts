import { useEffect } from "react";
import { create } from "zustand";

import { messageOf } from "../useBackendData";
import { devServersApi } from "./devServersApi";
import type { MineView } from "./devServerSchemas";

// The extension prompt opens 30 minutes before the cap, so a minute's delay costs nothing.
const POLL_MS = 60_000;

interface MyLeasesState {
  mine: MineView | null;
  loadError: string | null;
  load: () => Promise<void>;
}

/** The person's own leases and queue places, for the inbox and the dev server view. */
export const useMyLeasesStore = create<MyLeasesState>((set) => ({
  mine: null,
  loadError: null,
  load: () =>
    devServersApi.mine().then(
      (mine) => set({ mine, loadError: null }),
      (error: unknown) => set({ loadError: messageOf(error) }),
    ),
}));

let watchers = 0;
let interval: number | undefined;

/** Keeps the person's leases current while any caller is mounted and signed in. */
export function useMyLeasesPolling(signedIn: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no lease stream.
  useEffect(() => {
    if (!signedIn) return;
    watchers += 1;
    if (watchers === 1) {
      void useMyLeasesStore.getState().load();
      interval = window.setInterval(() => {
        if (document.visibilityState === "visible") void useMyLeasesStore.getState().load();
      }, POLL_MS);
    }
    return () => {
      watchers -= 1;
      if (watchers === 0) window.clearInterval(interval);
    };
  }, [signedIn]);
}
