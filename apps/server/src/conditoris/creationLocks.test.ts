// @effect-diagnostics nodeBuiltinImport:off - the test ages lock files with plain fs.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { expect } from "vite-plus/test";
import * as TestClock from "effect/testing/TestClock";

import { releaseAbandonedLocks, whileCreating } from "./creationLocks.ts";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const MINUTE = 60_000;

it.layer(NodeServices.layer)("releaseAbandonedLocks", (it) => {
  it.effect("releases only the app's own locks whose creation is over", () =>
    Effect.acquireUseRelease(
      Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-locks-"))),
      (commonDir) =>
        Effect.gen(function* () {
          yield* TestClock.setTime(NOW);
          const lock = (name: string, reason: string, ageMs: number) => {
            const file = NodePath.join(commonDir, "worktrees", name, "locked");
            NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
            NodeFS.writeFileSync(file, reason);
            const at = (NOW - ageMs) / 1000;
            NodeFS.utimesSync(file, at, at);
          };
          lock("abandoned", "t3-create-1\n", 30 * MINUTE);
          lock("recent", "t3-create-2\n", MINUTE);
          lock("running", "t3-create-3\n", 30 * MINUTE);
          lock("persons", "on a USB drive\n", 30 * MINUTE);

          yield* whileCreating("t3-create-3", releaseAbandonedLocks(commonDir));

          const locked = NodeFS.readdirSync(NodePath.join(commonDir, "worktrees")).filter((name) =>
            NodeFS.existsSync(NodePath.join(commonDir, "worktrees", name, "locked")),
          );
          expect(locked.toSorted()).toEqual(["persons", "recent", "running"]);
        }),
      (commonDir) => Effect.sync(() => NodeFS.rmSync(commonDir, { recursive: true, force: true })),
    ),
  );
});
