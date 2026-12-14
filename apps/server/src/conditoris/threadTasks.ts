// A thread is told its task just before its first turn, so an hour is plenty, and the cap keeps a
// client that never starts its threads from growing the map.
const TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 200;

/**
 * The tasks new threads should join, kept in memory until each thread opens its session. A server
 * restart in between loses the entry, and that thread starts a task of its own.
 */
export function makeThreadTasks(now: () => number = Date.now) {
  const entries = new Map<string, { readonly taskId: string; readonly at: number }>();

  const dropExpired = () => {
    const cutoff = now() - TTL_MS;
    for (const [thread, entry] of entries) {
      if (entry.at < cutoff) entries.delete(thread);
    }
  };

  return {
    remember(thread: string, taskId: string) {
      dropExpired();
      entries.delete(thread);
      entries.set(thread, { taskId, at: now() });
      while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
    },
    /** The task `thread` should join, once: the backend keeps the session on it afterwards. */
    take(thread: string | null): string | null {
      if (thread === null) return null;
      dropExpired();
      const entry = entries.get(thread);
      entries.delete(thread);
      return entry?.taskId ?? null;
    },
  };
}

export type ThreadTasks = ReturnType<typeof makeThreadTasks>;

export const threadTasks: ThreadTasks = makeThreadTasks();
