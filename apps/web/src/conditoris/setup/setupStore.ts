import { create } from "zustand";

import { messageOf } from "../useBackendData";
import { setupApi } from "./setupApi";
import type { Check, SetupProgress } from "./setupModel";

interface SetupState {
  progress: SetupProgress;
  /**
   * Reads both links again. Concurrent callers share one request. A request that a `reset`
   * overtook answers `CHECKING` and changes nothing.
   */
  refresh: () => Promise<SetupProgress>;
  /** Forgets the links, as after a sign-out. Answers still on their way are dropped. */
  reset: () => void;
}

export const CHECKING: SetupProgress = {
  github: { kind: "checking" },
  linear: { kind: "checking" },
};

function check<T>(load: Promise<T>): Promise<Check<T>> {
  return load.then(
    (value) => ({ kind: "loaded", value }),
    (error: unknown) => ({ kind: "failed", message: messageOf(error) }),
  );
}

let inFlight: Promise<SetupProgress> | null = null;
// Each sign-out or account change starts a new generation; older answers belong to the last one.
let generation = 0;

/** Where the member stands with the GitHub and Linear links, shared by every place that shows it. */
export const useSetupStore = create<SetupState>()((set) => ({
  progress: CHECKING,
  refresh: () => {
    if (inFlight !== null) return inFlight;
    const asked = generation;
    const request = Promise.all([check(setupApi.gitHub()), check(setupApi.linear())])
      .then(([github, linear]) => {
        if (asked !== generation) return CHECKING;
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
  reset: () => {
    generation += 1;
    inFlight = null;
    set({ progress: CHECKING });
  },
}));
