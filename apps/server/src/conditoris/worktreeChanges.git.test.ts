// @effect-diagnostics nodeBuiltinImport:off - the test builds a throwaway repository with plain fs and git.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { it } from "@effect/vitest";
import { afterAll, expect } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import { detachedBaseRef } from "./codeitorisHttp.ts";
import { cachedBranchRange, worktreeView } from "./worktreeChanges.ts";

const repo = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-worktree-"));
afterAll(() => NodeFS.rmSync(repo, { recursive: true, force: true }));

const git = (...args: string[]) =>
  NodeChildProcess.execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
const write = (path: string, text: string) => {
  NodeFS.mkdirSync(NodePath.dirname(NodePath.join(repo, path)), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(repo, path), text);
};

const layer = Layer.mergeAll(
  GitVcsDriver.layer.pipe(
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-worktree-changes-" })),
    Layer.provideMerge(VcsProcess.layer),
  ),
  ProcessRunner.layer,
).pipe(Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

it.layer(layer)("worktreeView", (it) => {
  it.effect("lists a branch's committed work with its uncommitted and untracked files", () =>
    Effect.gen(function* () {
      git("init", "--quiet", "--initial-branch=main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      write("core/Player.kt", "class Player\n");
      write("core/Old.kt", "class Old\n");
      git("add", ".");
      git("commit", "--quiet", "-m", "base");
      const base = git("rev-parse", "HEAD");
      git("switch", "--quiet", "-c", "feat/mail");
      write("mail/Mailbox.kt", "class Mailbox\n");
      git("rm", "--quiet", "core/Old.kt");
      git("add", ".");
      git("commit", "--quiet", "-m", "split mail into its own module");
      write("core/Player.kt", "class Player(val name: String)\n");
      write("notes.txt", "todo\n");

      const driver = yield* GitVcsDriver.GitVcsDriver;
      const branchRange = cachedBranchRange((root) =>
        driver
          .getReviewDiffPreview({
            cwd: root,
            sourceKind: "branch-range",
            trackedOnly: true,
            metadataOnly: true,
          })
          .pipe(
            Effect.map((preview) => preview.sources.find((s) => s.kind === "branch-range") ?? null),
            Effect.orElseSucceed(() => null),
          ),
      );
      const view = yield* worktreeView(repo, branchRange);

      const [described] = view!.repos;
      expect(described!.changes).toEqual([
        { path: "core/Player.kt", kind: "M" },
        { path: "notes.txt", kind: "A" },
      ]);
      expect(described!.sinceBase).toMatchObject({ mergeBase: base, changesOmitted: false });
      expect(
        described!.sinceBase!.changes.toSorted((a, b) => a.path.localeCompare(b.path)),
      ).toEqual([
        { path: "core/Old.kt", kind: "D" },
        { path: "core/Player.kt", kind: "M" },
        { path: "mail/Mailbox.kt", kind: "A" },
      ]);
    }),
  );
});

it.layer(layer)("detachedBaseRef", (it) => {
  it.effect(
    "finds a base for a detached HEAD from the branch at HEAD, else the remote default",
    () =>
      Effect.gen(function* () {
        const detached = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-detached-"));
        const run = (...args: string[]) =>
          NodeChildProcess.execFileSync("git", ["-C", detached, ...args], { encoding: "utf8" });
        try {
          run("init", "--quiet", "--initial-branch=main");
          run("config", "user.email", "test@example.com");
          run("config", "user.name", "Test");
          run("commit", "--quiet", "--allow-empty", "-m", "base");
          expect(yield* detachedBaseRef(detached)).toBeNull();

          run("switch", "--quiet", "-c", "feat/split");
          run("commit", "--quiet", "--allow-empty", "-m", "split");
          run("switch", "--quiet", "--detach");
          expect(yield* detachedBaseRef(detached)).toBeNull();

          run("update-ref", "refs/remotes/origin/main", "main");
          run("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
          expect(yield* detachedBaseRef(detached)).toBe("origin/main");

          run("config", "branch.feat/split.t3-merge-base", "main");
          expect(yield* detachedBaseRef(detached)).toBe("main");
        } finally {
          NodeFS.rmSync(detached, { recursive: true, force: true });
        }
      }),
  );
});
