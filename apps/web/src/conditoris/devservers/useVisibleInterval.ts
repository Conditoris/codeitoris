import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

/**
 * Runs `tick` every `ms` while the tab is visible, and once when it comes back into view, so a
 * hidden tab sends no requests.
 */
export function useVisibleInterval(tick: () => void, ms: number) {
  const run = useStableCallback(() => {
    if (document.visibilityState === "visible") tick();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no dev server stream.
  useEffect(() => {
    const interval = window.setInterval(run, ms);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", run);
    };
  }, [ms, run]);
}
