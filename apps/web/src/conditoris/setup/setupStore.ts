import { create } from "zustand";

import { messageOf } from "../useBackendData";
import { setupApi } from "./setupApi";
import type { Check, SetupProgress } from "./setupModel";

interface SetupState {
  progress: SetupProgress;
  /** Reads both links again. Concurrent callers share one request. */
  refresh: () => Promise<SetupProgress>;
  reset: () => void;
}

const CHECKING: SetupProgress = { github: { kind: "checking" }, linear: { kind: "checking" } };

function check<T>(load: Promise<T>): Promise<Check<T>> {
  return load.then(
    (value) => ({ kind: "loaded", value }),
    (error: unknown) => ({ kind: "failed", message: messageOf(error) }),
  );
}

let inFlight: Promise<SetupProgress> | null = null;

/** Where the member stands with the GitHub and Linear links, shared by every place that shows it. */
export const useSetupStore = create<SetupState>()((set) => ({
  progress: CHECKING,
  refresh: () => {
    if (inFlight !== null) return inFlight;
    const request = Promise.all([check(setupApi.gitHub()), check(setupApi.linear())])
      .then(([github, linear]) => {
        const progress = { github, linear };
        set({ progress });
        return progress;
      })
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
    inFlight = request;
    return request;
  },
  reset: () => set({ progress: CHECKING }),
}));
