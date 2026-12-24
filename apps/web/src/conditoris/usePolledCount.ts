import { useEffect, useState } from "react";

const POLL_MS = 60_000;

/**
 * A sidebar count, read every minute and on window focus. Null until known and after a failed
 * read: the page itself says what went wrong. `load` should be a module-level function.
 */
export function usePolledCount(load: () => Promise<number>): number | null {
  const [count, setCount] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend for a sidebar count on a timer and on window focus.
  useEffect(() => {
    let active = true;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      load().then(
        (next) => active && setCount(next),
        () => active && setCount(null),
      );
    };
    check();
    const interval = window.setInterval(check, POLL_MS);
    window.addEventListener("focus", check);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
    };
  }, [load]);
  return count;
}
