import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import { resolveWorktreesDirectory } from "../worktreesDirectory.ts";

/**
 * `projects` inside the worktree folder, so a server project's clones and the worktrees made from
 * them share one folder, apart from the person's own checkouts. Null when the worktree setting
 * names no folder this machine can use.
 */
export function serverProjectsRootFor(
  worktreesSetting: string,
  defaultWorktreesDir: string,
  path: Path.Path,
  home: string,
): string | null {
  const worktrees = resolveWorktreesDirectory(worktreesSetting, defaultWorktreesDir, path, home);
  return worktrees === null ? null : path.join(worktrees, "projects");
}

/** Reads the current settings on every run. Null where the server's settings are absent. */
export const makeServerProjectsRoot = Effect.gen(function* () {
  const config = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  const path = yield* Path.Path;
  if (Option.isNone(config) || Option.isNone(settings)) return Effect.succeed(null);
  return Effect.gen(function* () {
    const { worktreesDirectory } = yield* settings.value.getSettings.pipe(
      Effect.orElseSucceed(() => ({ worktreesDirectory: "" })),
    );
    return serverProjectsRootFor(
      worktreesDirectory,
      config.value.worktreesDir,
      path,
      yield* HostProcess.HomeDirectory,
    );
  });
});
