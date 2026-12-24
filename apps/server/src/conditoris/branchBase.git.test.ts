// @effect-diagnostics nodeBuiltinImport:off - the test builds throwaway repositories with plain fs and git.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { expect } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import { movedBaseRef } from "./branchBase.ts";

const layer = ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer));

/** main, then origin/import two commits ahead of it, then feat/server created from main. */
const withRepo = <A, E, R>(
  use: (git: (...args: string[]) => string, repo: string) => Effect.Effect<A, E, R>,
) =>
  Effect.acquireUseRelease(
    Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-base-"))),
    (repo) => {
      const git = (...args: string[]) =>
        NodeChildProcess.execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
      git("init", "--quiet", "--initial-branch=main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      commit(git, "base");
      git("update-ref", "refs/remotes/origin/main", "main");
      git("switch", "--quiet", "-c", "import");
      commit(git, "import one");
      commit(git, "import two");
      git("update-ref", "refs/remotes/origin/import", "import");
      git("switch", "--quiet", "-c", "feat/server", "main");
      git("branch", "--quiet", "-D", "import");
      git("config", "branch.feat/server.t3-merge-base", "main");
      return use(git, repo);
    },
    (repo) => Effect.sync(() => NodeFS.rmSync(repo, { recursive: true, force: true })),
  );

const commit = (git: (...args: string[]) => string, message: string) =>
  git("commit", "--quiet", "--allow-empty", "-m", message);

it.layer(layer)("movedBaseRef", (it) => {
  it.effect("keeps the recorded base of a branch that never moved", () =>
    withRepo((git, repo) =>
      Effect.gen(function* () {
        commit(git, "own work");
        expect(yield* movedBaseRef(repo)).toBeNull();
      }),
    ),
  );

  it.effect("finds the remote branch an agent reset the branch onto", () =>
    withRepo((git, repo) =>
      Effect.gen(function* () {
        git("reset", "--quiet", "--hard", "origin/import");
        commit(git, "own work");
        const own = git("rev-parse", "HEAD");
        commit(git, "undone");
        git("reset", "--quiet", "--hard", own);
        expect(yield* movedBaseRef(repo)).toBe("origin/import");
      }),
    ),
  );

  it.effect("finds the remote branch an untouched branch fast-forwarded to", () =>
    withRepo((git, repo) =>
      Effect.gen(function* () {
        git("merge", "--quiet", "--ff-only", "origin/import");
        commit(git, "own work");
        expect(yield* movedBaseRef(repo)).toBe("origin/import");
      }),
    ),
  );

  it.effect("ignores a reset to the branch's own remote", () =>
    withRepo((git, repo) =>
      Effect.gen(function* () {
        commit(git, "own work");
        git("update-ref", "refs/remotes/origin/feat/server", "HEAD");
        git("reset", "--quiet", "--hard", "origin/feat/server");
        expect(yield* movedBaseRef(repo)).toBeNull();
      }),
    ),
  );

  it.effect("goes back to the recorded base once that holds the other branch's work", () =>
    withRepo((git, repo) =>
      Effect.gen(function* () {
        git("reset", "--quiet", "--hard", "origin/import");
        commit(git, "own work");
        git("update-ref", "refs/remotes/origin/main", "origin/import");
        expect(yield* movedBaseRef(repo)).toBeNull();
      }),
    ),
  );
});
