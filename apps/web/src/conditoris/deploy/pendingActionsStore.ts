import type { PendingAction } from "@conditoris/client/deploy";
import { useEffect } from "react";
import { create } from "zustand";

import { holdsAnywhere, loadMemberAccess } from "../memberAccess";
import { messageOf } from "../useBackendData";
import { DEPLOY_PAGES_ON, deployApi } from "./deployApi";

// An action expires 10 minutes after it is proposed, so a 30 second delay still leaves time.
const POLL_MS = 30_000;
// Permissions change in the dashboard without telling Codeitoris, so the answer goes stale.
export const DEPLOYER_RECHECK_MS = 5 * 60_000;

interface PendingActionsState {
  /** Null until the first load, and for members without `deploy` anywhere. */
  actions: ReadonlyArray<PendingAction> | null;
  deployer: boolean | null;
  deployerCheckedAt: number;
  loadError: string | null;
  load: () => Promise<void>;
  /** Asks the backend again whether the member holds `deploy`, then reloads. */
  recheckDeployer: () => Promise<void>;
}

/** The pending actions waiting on the person, for the header banner, the inbox and Deploy. */
export const usePendingActionsStore = create<PendingActionsState>((set, get) => ({
  actions: null,
  deployer: null,
  deployerCheckedAt: 0,
  loadError: null,
  load: async () => {
    if (!DEPLOY_PAGES_ON) {
      set({ deployer: false, actions: null });
      return;
    }
    try {
      let deployer = get().deployer;
      if (deployer === null || Date.now() - get().deployerCheckedAt >= DEPLOYER_RECHECK_MS) {
        deployer = holdsAnywhere((await loadMemberAccess()).access, "deploy");
        set({ deployer, deployerCheckedAt: Date.now() });
      }
      if (!deployer) {
        set({ actions: null, loadError: null });
        return;
      }
      set({ actions: await deployApi.actions(), loadError: null });
    } catch (error: unknown) {
      set({ loadError: messageOf(error) });
    }
  },
  recheckDeployer: () => {
    set({ deployerCheckedAt: 0 });
    return get().load();
  },
}));

let watchers = 0;
let interval: number | undefined;

const loadIfVisible = () => {
  if (document.visibilityState === "visible") void usePendingActionsStore.getState().load();
};
const recheckOnFocus = () => void usePendingActionsStore.getState().recheckDeployer();

/** Keeps the pending actions current while any caller is mounted and signed in. */
export function usePendingActionsPolling(signedIn: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no pending action stream yet.
  useEffect(() => {
    if (!signedIn) {
      usePendingActionsStore.setState({
        actions: null,
        deployer: null,
        deployerCheckedAt: 0,
        loadError: null,
      });
      return;
    }
    watchers += 1;
    if (watchers === 1) {
      void usePendingActionsStore.getState().load();
      interval = window.setInterval(loadIfVisible, POLL_MS);
      window.addEventListener("focus", recheckOnFocus);
    }
    return () => {
      watchers -= 1;
      if (watchers === 0) {
        window.clearInterval(interval);
        window.removeEventListener("focus", recheckOnFocus);
      }
    };
  }, [signedIn]);
}
