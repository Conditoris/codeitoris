import type { PendingActionView } from "@conditoris/client/deploy";
import { useEffect } from "react";
import { create } from "zustand";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { holdsAnywhere, loadMemberAccess } from "../memberAccess";
import { messageOf } from "../useBackendData";
import { deployApi } from "./deployApi";
import { needsYou, type Viewer } from "./deployModel";

// An action expires 10 minutes after it is proposed, so a 30 second delay still leaves time.
const POLL_MS = 30_000;
// Permissions change in the dashboard without telling Codeitoris, so the answer goes stale.
export const DEPLOYER_RECHECK_MS = 5 * 60_000;

interface PendingActionsState {
  /** Null until the first load, and for members without `deploy` anywhere. */
  actions: ReadonlyArray<PendingActionView> | null;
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

/** The signed-in member's id and whether they hold `deploy`, each null until known. */
export function useViewer(): Viewer {
  const id = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const deployer = usePendingActionsStore((state) => state.deployer);
  return { id, deployer };
}

/** The actions the signed-in member can move on now, soonest to expire first. */
export function useActionsToConfirm(now: number): ReadonlyArray<PendingActionView> {
  const actions = usePendingActionsStore((state) => state.actions);
  return needsYou(actions ?? [], now, useViewer());
}
