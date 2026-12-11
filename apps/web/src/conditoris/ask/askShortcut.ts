import { matchesKeybindingShortcut, parseKeybindingShortcut } from "@t3tools/shared/keybindings";
import { useEffect } from "react";

import { formatShortcutLabel } from "~/keybindings";
import { isTerminalFocused } from "~/lib/terminalFocus";

import { useAskStore } from "./askStore";

// Upstream binds mod+k to its command palette. mod+/ is free in its defaults and reads as "?".
const ASK_SHORTCUT = parseKeybindingShortcut("mod+/")!;

export const askShortcutLabel = () => formatShortcutLabel(ASK_SHORTCUT);

/** Marks the header field's input, so the shortcut can find the one on screen. */
export const ASK_FIELD = { "data-ask-field": "" };

// An open modal hides the page behind it from assistive tech and takes its focus back.
const usableField = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>("[data-ask-field]")).find(
    (field) => field.checkVisibility() && field.closest("[inert], [aria-hidden=true]") === null,
  );

function openAsk() {
  const { dialogOpen, setDialogOpen } = useAskStore.getState();
  const field = dialogOpen ? undefined : usableField();
  if (field === undefined) {
    setDialogOpen(!dialogOpen);
    return;
  }
  field.focus();
  field.select();
  field.click();
}

/**
 * Ctrl+/ from anywhere but a terminal, which reads it itself: puts the caret in the header's ask
 * field, or opens and closes the dialog where the screen shows no field.
 */
export function useAskShortcut() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the ask shortcut on the window while the sidebar is mounted.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isTerminalFocused()) return;
      if (!matchesKeybindingShortcut(event, ASK_SHORTCUT, navigator.platform)) return;
      event.preventDefault();
      if (!event.repeat) openAsk();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
