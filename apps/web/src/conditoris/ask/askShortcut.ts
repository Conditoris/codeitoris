import { matchesKeybindingShortcut, parseKeybindingShortcut } from "@t3tools/shared/keybindings";
import { useEffect } from "react";

import { formatShortcutLabel } from "~/keybindings";
import { isTerminalFocused } from "~/lib/terminalFocus";

import { useAskStore } from "./askStore";

// Upstream binds mod+k to its command palette. mod+/ is free in its defaults and reads as "?".
const ASK_SHORTCUT = parseKeybindingShortcut("mod+/")!;

export const askShortcutLabel = () => formatShortcutLabel(ASK_SHORTCUT);

/** Opens and closes the ask dialog from anywhere but a terminal, which reads Ctrl+/ itself. */
export function useAskShortcut() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the ask shortcut on the window while the sidebar is mounted.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isTerminalFocused()) return;
      if (!matchesKeybindingShortcut(event, ASK_SHORTCUT, navigator.platform)) return;
      event.preventDefault();
      if (!event.repeat) useAskStore.getState().toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
