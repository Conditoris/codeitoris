import type { TestPilotStatus } from "@conditoris/client/testpilot";
import { useEffect, useRef, useState } from "react";

import { messageOf } from "../useBackendData";
import { isBusy } from "./setupModel";
import { testPilotApi } from "./testPilotApi";

const BUSY_POLL_MS = 1_000;
const IDLE_POLL_MS = 4_000;
const LIVE_POLL_MS = 3_000;

/**
 * Reads `load` now and every `ms(value)` while the document is visible. `ms` sees the last value,
 * so a busy step can be followed closely and a quiet one less often. Both should be module-level.
 */
function usePolled<T>(load: () => Promise<T>, ms: (value: T | null) => number) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<T | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the environment server's TestPilot state, which has no event stream.
  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    let running = false;
    const tick = async () => {
      running = true;
      if (document.visibilityState === "visible") {
        await load().then(
          (next) => {
            if (stopped) return;
            latest.current = next;
            setValue(next);
            setError(null);
          },
          (cause: unknown) => {
            if (!stopped) setError(messageOf(cause));
          },
        );
      }
      running = false;
      if (!stopped) timer = window.setTimeout(tick, ms(latest.current));
    };
    void tick();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || running) return;
      window.clearTimeout(timer);
      void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, ms]);

  const set = (next: T) => {
    latest.current = next;
    setValue(next);
  };
  return { value, error, set };
}

const statusDelay = (status: TestPilotStatus | null) =>
  status !== null && isBusy(status) ? BUSY_POLL_MS : IDLE_POLL_MS;
const liveDelay = () => LIVE_POLL_MS;

/** This machine's first-run steps and clients, followed every second while something runs. */
export function useTestPilotStatus() {
  const { value, error, set } = usePolled(testPilotApi.status, statusDelay);
  return { status: value, error, set };
}

/** Clients the backend lets this member see, here and on teammates' machines. */
export function useLiveClients() {
  const { value, error } = usePolled(testPilotApi.live, liveDelay);
  return { live: value, error };
}
