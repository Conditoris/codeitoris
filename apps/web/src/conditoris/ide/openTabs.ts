import { useState } from "react";

interface OpenTabs {
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
}

const NO_TABS: OpenTabs = { tabs: [], active: null };
const REMEMBERED_THREADS = 50;
const remembered = new Map<string, OpenTabs>();

function remember(key: string, tabs: OpenTabs) {
  remembered.delete(key);
  remembered.set(key, tabs);
  if (remembered.size > REMEMBERED_THREADS) {
    remembered.delete(remembered.keys().next().value!);
  }
}

/** Opens a file in another thread's tabs, for its workspace to show when it opens. */
export function openFileIn(threadKey: string, path: string) {
  const current = remembered.get(threadKey) ?? NO_TABS;
  remember(threadKey, {
    tabs: current.tabs.includes(path) ? current.tabs : [...current.tabs, path],
    active: path,
  });
}

/**
 * The files open for one thread. They outlive the workspace, so switching to another session or
 * agent and back finds them open again, until the app reloads.
 */
export function useOpenTabs(threadKey: string) {
  const [state, setState] = useState(() => remembered.get(threadKey) ?? NO_TABS);
  const update = (change: (current: OpenTabs) => OpenTabs) => {
    setState((current) => {
      const next = change(current);
      remember(threadKey, next);
      return next;
    });
  };
  return [state, update] as const;
}
