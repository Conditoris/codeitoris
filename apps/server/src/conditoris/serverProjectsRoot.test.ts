import { describe, expect, it } from "@effect/vitest";
import * as NodePath from "@effect/platform-node/NodePath";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { serverProjectsRootFor } from "./serverProjectsRoot.ts";

const DEFAULT = "C:\\Users\\me\\.codeitoris\\worktrees";
const HOME = "C:\\Users\\me";

describe("serverProjectsRootFor", () => {
  it.effect("puts server projects in the worktree folder from settings", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expect(serverProjectsRootFor("D:\\Dev\\worktrees", DEFAULT, path, HOME)).toBe(
        "D:\\Dev\\worktrees\\projects",
      );
      expect(serverProjectsRootFor("~/wt", DEFAULT, path, HOME)).toBe(
        "C:\\Users\\me\\wt\\projects",
      );
    }).pipe(Effect.provide(NodePath.layerWin32)),
  );

  it.effect("uses the default worktree folder when the setting is empty", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expect(serverProjectsRootFor("", DEFAULT, path, HOME)).toBe(
        "C:\\Users\\me\\.codeitoris\\worktrees\\projects",
      );
    }).pipe(Effect.provide(NodePath.layerWin32)),
  );

  it.effect("gives no folder for a relative setting or a drive root", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      expect(serverProjectsRootFor("worktrees", DEFAULT, path, HOME)).toBeNull();
      expect(serverProjectsRootFor("D:\\", DEFAULT, path, HOME)).toBeNull();
    }).pipe(Effect.provide(NodePath.layerWin32)),
  );
});
