import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import { makeIsManagedWorktreePath } from "../worktreesDirectory.ts";

/**
 * Whether a folder is a worktree this server made, or inside one. A session on several projects
 * works in a project's folder inside its worktree, one level below the path the upstream check
 * accepts. False where the server's settings are absent.
 */
export const makeIsInManagedWorktree = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  if (Option.isNone(config) || Option.isNone(settings)) {
    return (_folder: string) => Effect.succeed(false);
  }
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isManagedWorktreePath = yield* makeIsManagedWorktreePath.pipe(
    Effect.provideService(ServerConfig.ServerConfig, config.value),
    Effect.provideService(ServerSettings.ServerSettingsService, settings.value),
  );
  return Effect.fn("Codeitoris.isInManagedWorktree")(function* (folder: string) {
    if (yield* isManagedWorktreePath(folder)) return true;
    // A link inside a worktree can point outside it, so the parents come from the real path.
    const real = yield* fileSystem.realPath(folder).pipe(Effect.option);
    if (Option.isNone(real)) return false;
    let current = real.value;
    while (path.dirname(current) !== current) {
      if (yield* isManagedWorktreePath(current)) return true;
      current = path.dirname(current);
    }
    return false;
  });
});
