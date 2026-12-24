import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

const PREFIX = "t3-create-";
// Another copy of the app can be making a worktree in the same repository.
const ABANDONED_AFTER_MS = 10 * 60_000;

const held = new Set<string>();

/** Runs `create` with its lock reason counted as in use. */
export const whileCreating = <A, E, R>(
  reason: string | undefined,
  create: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  reason === undefined
    ? create
    : Effect.acquireUseRelease(
        Effect.sync(() => held.add(reason)),
        () => create,
        () => Effect.sync(() => held.delete(reason)),
      );

/**
 * Removes the lock a worktree still has from its own creation, when that creation is over. Git
 * neither removes nor recreates a locked worktree, so one the app failed to unlock, or was closed
 * before unlocking, could never be cleaned up. Any other lock stays.
 */
export const releaseAbandonedLock = Effect.fn("Codeitoris.releaseAbandonedLock")(function* (
  adminDir: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const lockFile = path.join(adminDir, "locked");
  yield* Effect.gen(function* () {
    const reason = (yield* fileSystem.readFileString(lockFile)).trim();
    if (!reason.startsWith(PREFIX) || held.has(reason)) return;
    const { mtime } = yield* fileSystem.stat(lockFile);
    if (Option.isNone(mtime)) return;
    if ((yield* Clock.currentTimeMillis) - mtime.value.getTime() < ABANDONED_AFTER_MS) return;
    yield* fileSystem.remove(lockFile);
  }).pipe(Effect.ignore);
});

/** `releaseAbandonedLock` for every worktree registered under `commonDir`. */
export const releaseAbandonedLocks = Effect.fn("Codeitoris.releaseAbandonedLocks")(function* (
  commonDir: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const registrations = path.join(commonDir, "worktrees");
  const entries = yield* fileSystem
    .readDirectory(registrations)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  yield* Effect.forEach(entries, (entry) => releaseAbandonedLock(path.join(registrations, entry)), {
    concurrency: 8,
    discard: true,
  });
});
