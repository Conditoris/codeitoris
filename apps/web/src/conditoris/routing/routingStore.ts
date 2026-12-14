import type { ProjectView } from "@conditoris/client/memory";
import type { RouteTaskView } from "@conditoris/client/route";
import { create } from "zustand";

import type { Destination, RouteTarget } from "./routeModel";

/** Where a draft's routing stands while its send waits. */
export type RoutingPhase =
  | { readonly kind: "routing" }
  | {
      readonly kind: "offer-join";
      readonly task: RouteTaskView;
      readonly join: Destination;
      readonly own: Destination;
    }
  | { readonly kind: "choose"; readonly candidates: ReadonlyArray<Destination> }
  | {
      readonly kind: "setup";
      readonly server: ProjectView;
      readonly to: Destination;
      /** What setup is doing now; null before the person starts it. */
      readonly step: string | null;
      readonly error: string | null;
    }
  /** The backend could not route it: the app's own project picker decides, and the next send goes. */
  | { readonly kind: "ask"; readonly message: string }
  /** The person may not start or join work there; the backend's note says what they lack. */
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "failed"; readonly message: string };

interface RoutingState {
  readonly phases: Readonly<Record<string, RoutingPhase>>;
  /** The project the person picked for a draft; routing then looks for tasks only inside it. */
  readonly picked: Readonly<Record<string, RouteTarget>>;
  readonly setPhase: (draftId: string, phase: RoutingPhase | null) => void;
  readonly pick: (draftId: string, project: RouteTarget | null) => void;
}

const without = <V>(record: Readonly<Record<string, V>>, key: string) => {
  const { [key]: _dropped, ...rest } = record;
  return rest;
};

export const useRoutingStore = create<RoutingState>()((set) => ({
  phases: {},
  picked: {},
  setPhase: (draftId, phase) =>
    set((state) => ({
      phases:
        phase === null ? without(state.phases, draftId) : { ...state.phases, [draftId]: phase },
    })),
  pick: (draftId, project) =>
    set((state) => ({
      picked:
        project === null ? without(state.picked, draftId) : { ...state.picked, [draftId]: project },
    })),
}));
