import {
  type CachedOriginal,
  CachedOriginal as CachedOriginalSchema,
  contentHashOf,
  type DraftFile,
  linesOf,
  type OriginalCode,
  originalAt,
  type PlacedFileView,
  placeCorrection,
} from "@conditoris/client/corrections";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import { git } from "./backendSessionOpen.ts";

const CACHE_FILE = "codeitoris-review-cache.json";
// Originals of corrections whose review never went out stop growing the file past this.
const MAX_CACHED_SESSIONS = 200;

const CacheFile = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Array(CachedOriginalSchema)),
);
const decodeCache = Schema.decodeUnknownEffect(CacheFile);
const encodeCache = Schema.encodeEffect(CacheFile);

type Cache = Readonly<Record<string, ReadonlyArray<CachedOriginal>>>;

/**
 * The original code and context of corrections written on this machine, by session. It never
 * leaves the machine: the backend's draft holds notes and anchors only.
 */
export const makeReviewCache = Effect.fn("Codeitoris.makeReviewCache")(function* (
  stateDir: string,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const filePath = path.join(stateDir, CACHE_FILE);
  const lock = yield* Semaphore.make(1);

  const read: Effect.Effect<Cache> = fileSystem.readFileString(filePath).pipe(
    Effect.flatMap(decodeCache),
    Effect.orElseSucceed((): Cache => ({})),
  );

  const write = (cache: Cache) =>
    encodeCache(cache).pipe(
      Effect.flatMap((contents) => writeFileStringAtomically({ filePath, contents })),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.catchCause((cause) =>
        Effect.logWarning("Codeitoris could not save review originals.", { cause }),
      ),
    );

  const update = (change: (cache: Cache) => Cache) =>
    lock.withPermits(1)(Effect.flatMap(read, (cache) => write(change(cache))));

  return {
    originals: (sessionId: string) =>
      Effect.map(
        read,
        (cache) => new Map((cache[sessionId] ?? []).map((entry) => [entry.id, entry])),
      ),
    /** Keeps the originals of `keep` and adds `add`, dropping the rest for this session. */
    put: (sessionId: string, keep: ReadonlyArray<string>, add: ReadonlyArray<CachedOriginal>) =>
      update((cache) => {
        const kept = new Set(keep);
        const added = new Set(add.map((entry) => entry.id));
        const entries = [
          ...(cache[sessionId] ?? []).filter((entry) => kept.has(entry.id) && !added.has(entry.id)),
          ...add,
        ];
        const { [sessionId]: _dropped, ...others } = cache;
        const sessions = Object.entries(others).slice(-(MAX_CACHED_SESSIONS - 1));
        return Object.fromEntries(
          entries.length === 0 ? sessions : [...sessions, [sessionId, entries]],
        );
      }),
    forget: (sessionId: string) =>
      update((cache) => {
        const { [sessionId]: _dropped, ...others } = cache;
        return others;
      }),
  };
});
export type ReviewCache = Effect.Success<ReturnType<typeof makeReviewCache>>;

/** The file at `commit` from Git, when this machine has that commit. */
const textAtCommit = Effect.fn("Codeitoris.textAtCommit")(function* (
  absolute: string,
  commit: string,
) {
  const path = yield* Path.Path;
  return yield* git(
    path.dirname(absolute),
    ["show", `${commit}:./${path.basename(absolute)}`],
    true,
  );
});

/**
 * Where each correction of `file` sits in `folder` on this machine, by the four steps of plan
 * section 7.4. The original comes from this machine's cache, or else from Git when the draft's
 * commit is here and the file matched it when the corrections were written.
 */
export const placeFile = Effect.fn("Codeitoris.placeFile")(function* (
  folder: string,
  file: DraftFile,
  cached: ReadonlyMap<string, OriginalCode>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const absolute = path.resolve(folder, file.path);
  const inside = path.relative(path.resolve(folder), absolute);
  const text =
    inside.startsWith("..") || path.isAbsolute(inside)
      ? null
      : yield* fileSystem.readFileString(absolute).pipe(Effect.orElseSucceed(() => null));
  if (text === null) {
    return { path: file.path, available: false, corrections: [] } satisfies PlacedFileView;
  }
  const lines = linesOf(text);
  const contentHash = yield* Effect.promise(() => contentHashOf(text));
  const missing = file.corrections.some((correction) => !cached.has(correction.id));
  const fromGit =
    missing && file.clean && file.commit !== null && contentHash !== file.contentHash
      ? yield* textAtCommit(absolute, file.commit)
      : null;
  const gitLines = fromGit === null ? null : linesOf(fromGit);
  return {
    path: file.path,
    available: true,
    corrections: file.corrections.map((correction) => {
      const original =
        cached.get(correction.id) ??
        (gitLines === null ? null : originalAt(gitLines, correction.startLine, correction.endLine));
      const placement = placeCorrection({ lines, contentHash, file, correction, original });
      return { id: correction.id, ...placement };
    }),
  } satisfies PlacedFileView;
});

/** This machine's review cache, shared by the routes that fill it and the delivery that reads it. */
export class ReviewCacheService extends Context.Service<
  ReviewCacheService,
  { readonly cache: ReviewCache | null }
>()("t3/conditoris/reviewOriginals/ReviewCacheService") {}

/** No cache where the server has no state folder, as in some tests. */
export const reviewCacheLayer = Layer.effect(
  ReviewCacheService,
  Effect.gen(function* () {
    const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
    const cache = Option.isNone(config) ? null : yield* makeReviewCache(config.value.stateDir);
    return ReviewCacheService.of({ cache });
  }),
);
