import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useEffectEvent } from "react";

import { type RightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { readThreadShell } from "~/state/entities";

type PanelState = Pick<
  ReturnType<typeof useRightPanelStore.getState>,
  "byThreadKey" | "userActionRevisionByThreadKey" | "closeRevisionByThreadKey"
>;

/** The tab a click just opened in the thread's panel. Null for closes and for tabs agents open. */
export function clickedSurface(
  state: PanelState,
  previous: PanelState,
  threadKey: string,
): RightPanelSurface | null {
  const panel = state.byThreadKey[threadKey];
  if (
    panel === undefined ||
    !panel.isOpen ||
    panel === previous.byThreadKey[threadKey] ||
    state.userActionRevisionByThreadKey[threadKey] ===
      previous.userActionRevisionByThreadKey[threadKey] ||
    state.closeRevisionByThreadKey[threadKey] !== previous.closeRevisionByThreadKey[threadKey]
  ) {
    return null;
  }
  return panel.surfaces.find((surface) => surface.id === panel.activeSurfaceId) ?? null;
}

/**
 * The IDE page has no right panel, so what a chat button opens there would stay hidden. A
 * subagent's thread opens on this page instead, and everything else in the chat view, whose panel
 * already shows it.
 */
export function usePanelOnIdePage(
  threadRef: ScopedThreadRef,
  openThread: (ref: ScopedThreadRef) => void,
  openInChatView: (ref: ScopedThreadRef) => void,
) {
  const threadKey = scopedThreadKey(threadRef);
  const show = useEffectEvent((surface: RightPanelSurface) => {
    if (surface.kind === "thread") {
      const ref = scopeThreadRef(threadRef.environmentId, surface.threadId);
      if (readThreadShell(ref)?.lineage.sideChat !== true) {
        useRightPanelStore.getState().closeSurface(threadRef, surface.id);
        openThread(ref);
        return;
      }
    }
    openInChatView(threadRef);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the panel store, which buttons all over the chat write to, while this page is shown.
  useEffect(
    () =>
      useRightPanelStore.subscribe((state, previous) => {
        const surface = clickedSurface(state, previous, threadKey);
        if (surface !== null) show(surface);
      }),
    [threadKey],
  );
}
