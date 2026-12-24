import type { FolderRepoView } from "@conditoris/client/tickets";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { git, gitHubRepositoryName } from "./backendSessionOpen.ts";
import { originUrlFromDisk } from "./gitFromDisk.ts";

const MAX_FOLDERS = 400;
// The Tickets page asks each time a ticket opens; git runs once per folder with an origin.
const CACHE_MS = 30_000;

/** The folder's `origin`, or null when it has none or git was too slow to say. */
const originUrl = Effect.fn("Codeitoris.originUrl")(function* (folder: string) {
  const recorded = yield* Effect.promise(() => originUrlFromDisk(folder));
  if (recorded !== null && gitHubRepositoryName(recorded) !== null) return recorded;
  // Git's settings can turn a URL on another host, or an alias, into one on GitHub.
  return yield* git(folder, ["remote", "get-url", "origin"]);
});

/**
 * The GitHub repository each folder is a checkout of, read from its `origin` remote. Answers are
 * kept for 30 seconds per folder, except a missing one: git gives none when it is too slow, and
 * setup would then clone over a checkout it took for missing.
 */
export function makeFolderRepos(ttlMs = CACHE_MS) {
  const cache = new Map<string, { readonly at: number; readonly name: string | null }>();
  const cached = Effect.fnUntraced(function* (folder: string) {
    const now = yield* Clock.currentTimeMillis;
    const hit = cache.get(folder);
    if (hit !== undefined && now - hit.at < ttlMs) return hit.name;
    const origin = yield* originUrl(folder);
    if (origin === null) return null;
    const name = gitHubRepositoryName(origin);
    cache.set(folder, { at: now, name });
    return name;
  });
  return Effect.fn("Codeitoris.folderRepos")(function* (folders: ReadonlyArray<string>) {
    const unique = [...new Set(folders)].slice(0, MAX_FOLDERS);
    const names = yield* Effect.forEach(unique, cached, { concurrency: 4 });
    return unique.flatMap((folder, index): ReadonlyArray<FolderRepoView> => {
      const name = names[index];
      return name == null ? [] : [{ folder, name }];
    });
  });
}
