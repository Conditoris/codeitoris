import * as Schema from "effect/Schema";

// A thread is told its task just before its first turn, so an hour is plenty, and the cap keeps a
// client that never starts its threads from growing the file.
const TTL_MS = 60 * 60_000;
const MAX_ENTRIES = 200;

/** A task a new thread joins when its session opens. `at` is epoch milliseconds. */
export const ThreadTask = Schema.Struct({
  thread: Schema.String,
  taskId: Schema.String,
  at: Schema.Number,
});
export type ThreadTask = typeof ThreadTask.Type;

const fresh = (entries: ReadonlyArray<ThreadTask>, now: number) =>
  entries.filter((entry) => entry.at >= now - TTL_MS);

/** `entries` with `thread` now joining `taskId`, the oldest dropped past the cap. */
export function rememberThreadTask(
  entries: ReadonlyArray<ThreadTask>,
  thread: string,
  taskId: string,
  now: number,
): ReadonlyArray<ThreadTask> {
  const kept = fresh(entries, now).filter((entry) => entry.thread !== thread);
  return [...kept, { thread, taskId, at: now }].slice(-MAX_ENTRIES);
}

/** The task `thread` joins, taken out once: the backend keeps the session on it afterwards. */
export function takeThreadTask(
  entries: ReadonlyArray<ThreadTask>,
  thread: string,
  now: number,
): { readonly taskId: string | null; readonly entries: ReadonlyArray<ThreadTask> } {
  const kept = fresh(entries, now);
  return {
    taskId: kept.find((entry) => entry.thread === thread)?.taskId ?? null,
    entries: kept.filter((entry) => entry.thread !== thread),
  };
}
