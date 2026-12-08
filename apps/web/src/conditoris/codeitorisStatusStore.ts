import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { SessionView } from "@conditoris/client/schemas";
import { create } from "zustand";

import { codeitorisApi } from "./codeitorisApi";

export type MachinesState =
  | { readonly kind: "loading" }
  | { readonly kind: "loaded"; readonly sessions: ReadonlyArray<SessionView> }
  | { readonly kind: "failed"; readonly message: string };

interface CodeitorisStatusState {
  /** The last status the environment server sent; kept while a refresh fails. */
  status: CodeitorisStatus | null;
  /** Why the last refresh failed, when this environment's server did not answer. */
  loadError: string | null;
  /** An action the person started and is waiting on, such as saving the address. */
  pending: "backend" | "sign-in" | "cancel" | "sign-out" | null;
  /** Why the last action failed, shown beside the control that started it. */
  actionError: { readonly action: string; readonly message: string } | null;
  /** This account's signed-in machines, from the backend. */
  machines: MachinesState;
  loadMachines: () => Promise<void>;
  refresh: (options?: { readonly force?: boolean }) => Promise<void>;
  run: (
    action: NonNullable<CodeitorisStatusState["pending"]>,
    call: () => Promise<CodeitorisStatus>,
  ) => Promise<CodeitorisStatus | null>;
}

let inFlight: Promise<void> | null = null;

export const useCodeitorisStatusStore = create<CodeitorisStatusState>()((set, get) => ({
  status: null,
  loadError: null,
  pending: null,
  actionError: null,
  machines: { kind: "loading" },
  loadMachines: () =>
    codeitorisApi.sessions().then(
      (sessions) => set({ machines: { kind: "loaded", sessions } }),
      (error: unknown) =>
        set({
          machines: {
            kind: "failed",
            message: error instanceof Error ? error.message : String(error),
          },
        }),
    ),
  refresh: ({ force = false } = {}) => {
    // Several components poll; one request at a time is enough for all of them.
    if (inFlight !== null && !force) return inFlight;
    const request: Promise<void> = codeitorisApi
      .status(force)
      .then(
        (status) => set({ status, loadError: null }),
        (error: unknown) =>
          set({ loadError: error instanceof Error ? error.message : String(error) }),
      )
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
    inFlight = request;
    return request;
  },
  run: async (action, call) => {
    if (get().pending !== null) return null;
    set({ pending: action, actionError: null });
    try {
      const status = await call();
      set({ status, loadError: null, pending: null });
      return status;
    } catch (error) {
      set({
        pending: null,
        actionError: { action, message: error instanceof Error ? error.message : String(error) },
      });
      return null;
    }
  },
}));
