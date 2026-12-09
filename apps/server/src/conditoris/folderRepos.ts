import type { FolderRepoView } from "@conditoris/client/tickets";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { git, gitHubRepositoryName } from "./backendSessionOpen.ts";

const MAX_FOLDERS = 400;
// The Tickets page asks each time a ticket opens; git runs once per folder.
const CACHE_MS = 30_000;

/** `owner/name` of the folder's `origin` on GitHub, or null for any other remote or none. */
const originName = Effect.fn("Codeitoris.originName")(function* (folder: string) {
  const origin = yield* git(folder, ["remote", "get-url", "origin"]);
  return origin === null ? null : gitHubRepositoryName(origin);
});

/**
 * The GitHub repository each folder is a checkout of, read from its `origin` remote. Answers are
 * kept for 30 seconds per folder.
 */
export function makeFolderRepos(ttlMs = CACHE_MS) {
  const cache = new Map<string, { readonly at: number; readonly name: string | null }>();
  const cached = Effect.fnUntraced(function* (folder: string) {
    const now = yield* Clock.currentTimeMillis;
    const hit = cache.get(folder);
    if (hit !== undefined && now - hit.at < ttlMs) return hit.name;
    const name = yield* originName(folder);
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
