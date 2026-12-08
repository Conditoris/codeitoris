import { useEffect, useState } from "react";

const TICK_MS = 30_000;

/** The current time, refreshed every 30 seconds, for ages such as "3m" that must not freeze. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock: ages on the page move on with time, not with data.
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(interval);
  }, []);
  return now;
}
