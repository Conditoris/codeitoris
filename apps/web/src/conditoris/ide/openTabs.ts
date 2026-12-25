import { create } from "zustand";

import type { Reveal } from "./FilePane";

interface OpenTabs {
  readonly tabs: ReadonlyArray<string>;
  readonly active: string | null;
  /** The line the active file was opened at, if it was opened at one. */
  readonly reveal?: Reveal;
}

const NO_TABS: OpenTabs = { tabs: [], active: null };
const REMEMBERED_THREADS = 50;

const useStore = create<{ readonly threads: ReadonlyMap<string, OpenTabs> }>(() => ({
  threads: new Map(),
}));

function change(threadKey: string, next: (current: OpenTabs) => OpenTabs) {
  useStore.setState(({ threads }) => {
    const changed = new Map(threads);
    changed.delete(threadKey);
    changed.set(threadKey, next(threads.get(threadKey) ?? NO_TABS));
    if (changed.size > REMEMBERED_THREADS) changed.delete(changed.keys().next().value!);
    return { threads: changed };
  });
}

/** Opens a file in a thread's tabs, whether its workspace is on screen or opens later. */
export function openFileIn(threadKey: string, path: string, line?: number) {
  change(threadKey, ({ tabs }) => ({
    tabs: tabs.includes(path) ? tabs : [...tabs, path],
    active: path,
    ...(line === undefined ? {} : { reveal: { path, line, nonce: Date.now() } }),
  }));
}

/**
 * The files open for one thread. They outlive the workspace, so switching to another session or
 * agent and back finds them open again, until the app reloads.
 */
export function useOpenTabs(threadKey: string) {
  const state = useStore((store) => store.threads.get(threadKey) ?? NO_TABS);
  return [state, (next: (current: OpenTabs) => OpenTabs) => change(threadKey, next)] as const;
}
