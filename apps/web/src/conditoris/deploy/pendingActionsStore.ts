import type { PendingAction } from "@conditoris/client/deploy";
import { useEffect } from "react";
import { create } from "zustand";

import { holdsAnywhere, loadMemberAccess } from "../memberAccess";
import { messageOf } from "../useBackendData";
import { deployApi } from "./deployApi";

// An action expires 10 minutes after it is proposed, so a 30 second delay still leaves time.
const POLL_MS = 30_000;

interface PendingActionsState {
  /** Null until the first load, and for members without `deploy` anywhere. */
  actions: ReadonlyArray<PendingAction> | null;
  deployer: boolean | null;
  loadError: string | null;
  load: () => Promise<void>;
}

/** The pending actions waiting on the person, for the header banner, the inbox and Deploy. */
export const usePendingActionsStore = create<PendingActionsState>((set, get) => ({
  actions: null,
  deployer: null,
  loadError: null,
  load: async () => {
    try {
      let deployer = get().deployer;
      if (deployer === null) {
        deployer = holdsAnywhere((await loadMemberAccess()).access, "deploy");
        set({ deployer });
      }
      if (!deployer) return;
      set({ actions: await deployApi.actions(), loadError: null });
    } catch (error: unknown) {
      set({ loadError: messageOf(error) });
    }
  },
}));

let watchers = 0;
let interval: number | undefined;

/** Keeps the pending actions current while any caller is mounted and signed in. */
export function usePendingActionsPolling(signedIn: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no pending action stream yet.
  useEffect(() => {
    if (!signedIn) {
      usePendingActionsStore.setState({ actions: null, deployer: null, loadError: null });
      return;
    }
    watchers += 1;
    if (watchers === 1) {
      void usePendingActionsStore.getState().load();
      interval = window.setInterval(() => {
        if (document.visibilityState === "visible") void usePendingActionsStore.getState().load();
      }, POLL_MS);
    }
    return () => {
      watchers -= 1;
      if (watchers === 0) window.clearInterval(interval);
    };
  }, [signedIn]);
}
