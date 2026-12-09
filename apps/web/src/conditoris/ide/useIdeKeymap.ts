import { useEffect, useEffectEvent } from "react";

import { isMacPlatform } from "~/lib/utils";
import { registerCommands } from "~/shortcuts/dispatcher";

import { actionFor, createDoubleShift, type IdeAction } from "./ideKeymap";

const inRegion = (target: EventTarget | null, regions: ReadonlyArray<string>) =>
  target instanceof Element &&
  regions.some((region) => target.closest(`[data-ide-region="${region}"]`) !== null);

/**
 * IntelliJ's keys while the IDE page is open. They run in the capture phase ahead of upstream's
 * shortcuts, so where both want a key the page wins, as `IDE_KEYMAP` lists.
 */
export function useIdeKeymap(run: (action: IdeAction) => boolean) {
  const onKeyDown = useEffectEvent((event: KeyboardEvent): boolean => {
    if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return false;
    const action = actionFor(event, isMacPlatform(navigator.platform));
    if (action === null) return false;
    if (action === "focusEditor" && !inRegion(event.target, ["sessions", "tree"])) return false;
    if (!run(action)) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  });
  const onDoubleShift = useEffectEvent(() => run("searchEverywhere"));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the page's keymap with upstream's shortcut dispatcher while the page is mounted.
  useEffect(() => {
    const doubleShift = createDoubleShift();
    const stopKeys = registerCommands(
      {},
      { capture: true, onKeyDown: (event) => onKeyDown(event) },
    );
    const onShift = (event: KeyboardEvent) => {
      if (doubleShift(event)) onDoubleShift();
    };
    window.addEventListener("keydown", onShift, true);
    return () => {
      stopKeys();
      window.removeEventListener("keydown", onShift, true);
    };
  }, []);
}
