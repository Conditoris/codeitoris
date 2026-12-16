// @effect-diagnostics nodeBuiltinImport:off - the test builds real repositories on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Path from "effect/Path";
import { describe, expect, it } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import {
  binaryPathsOf,
  prepareReviewCheckout,
  removeReviewCheckout,
  remoteFor,
  reviewFileAt,
  reviewWorktreePath,
} from "./reviewCheckout.ts";

describe("binaryPathsOf", () => {
  it("lists files git counts as binary, by their new path after a rename", () => {
    const numstat = [
      "3\t1\tsrc/Claims.kt",
      "-\t-\tart/map.png",
      "-\t-\t",
      "art/old.png",
      "art/new.png",
      "0\t0\t",
      "src/A.kt",
      "src/B.kt",
      "",
    ].join("\0");
    expect(binaryPathsOf(numstat)).toEqual(["art/map.png", "art/new.png"]);
  });
});

describe("remoteFor", () => {
  const urls = [
    "remote.fork.url git@github.com:ben/claims.git",
    "remote.upstream.url https://github.com/Acme/Claims.git",
    "remote.origin.url https://gitlab.com/acme/claims",
  ].join("\n");

  it("picks the remote whose URL names the repository", () => {
    expect(remoteFor(urls, "acme/claims")).toBe("upstream");
    expect(remoteFor(urls, "ben/claims")).toBe("fork");
    expect(remoteFor(urls, "acme/other")).toBeNull();
  });

  it("prefers origin when several remotes name it", () => {
    expect(remoteFor(`${urls}\nremote.origin.url git@github.com:acme/claims`, "acme/claims")).toBe(
      "origin",
    );
  });
});

describe("reviewWorktreePath", () => {
  const path = NodePath.posix as unknown as Path.Path;

  it("sits two levels under the worktrees folder and differs between repositories", () => {
    const one = reviewWorktreePath("/wt", "/work/claims", "/work/claims/.git", 7, path);
    const other = reviewWorktreePath("/wt", "/old/claims", "/old/claims/.git", 7, path);
    expect(one).toMatch(/^\/wt\/claims\/review-7-[0-9a-f]{8}$/);
    expect(other).not.toBe(one);
  });
});

const git = (cwd: string, ...args: string[]) =>
  NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

const commitAll = (cwd: string, message: string) => {
  git(cwd, "add", "-A");
  git(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

/**
 * A GitHub stand-in with a pull request of 25 changed files over two commits, opened from a base
 * that moved on afterwards, and a project cloned from it before the pull request existed.
 */
function setUp() {
  const temp = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "review-")));
  const hub = NodePath.join(temp, "hub");
  NodeFS.mkdirSync(hub);
  git(hub, "init", "-q", "-b", "dev");
  NodeFS.writeFileSync(NodePath.join(hub, "README.md"), "# Claims\n");
  commitAll(hub, "start");

  const project = NodePath.join(temp, "claims");
  NodeChildProcess.execFileSync("git", ["clone", "-q", hub, project]);
  git(project, "remote", "set-url", "origin", "https://github.com/acme/claims.git");
  git(project, "config", `url.${hub}.insteadOf`, "https://github.com/acme/claims.git");

  git(hub, "checkout", "-q", "-b", "feature");
  for (let index = 1; index <= 20; index++) {
    NodeFS.writeFileSync(NodePath.join(hub, `file${index}.txt`), `${index}\n`);
  }
  commitAll(hub, "first half");
  for (let index = 21; index <= 25; index++) {
    NodeFS.writeFileSync(NodePath.join(hub, `file${index}.txt`), `${index}\n`);
  }
  const head = commitAll(hub, "second half");
  git(hub, "update-ref", "refs/pull/7/head", head);
  git(hub, "checkout", "-q", "dev");
  NodeFS.writeFileSync(NodePath.join(hub, "LATER.md"), "on dev after the branch\n");
  commitAll(hub, "dev moves on");

  const worktrees = NodePath.join(temp, "worktrees");
  return { temp, hub, project, head, worktrees };
}

const run = <A, E>(
  effect: Effect.Effect<A, E, ProcessRunner.ProcessRunner | NodeServices.NodeServices>,
) => effect.pipe(Effect.provide(ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer))));

describe("prepareReviewCheckout", () => {
  effectIt.effect(
    "checks the pull request out beside the project and lists every file GitHub would",
    () =>
      Effect.gen(function* () {
        const { temp, project, head, worktrees } = setUp();
        const branchBefore = git(project, "rev-parse", "--abbrev-ref", "HEAD");
        const request = { folder: project, repo: "acme/claims", number: 7, commit: head };
        const view = yield* run(prepareReviewCheckout({ ...request, baseRef: "dev" }, worktrees));

        expect(view.path.startsWith(NodePath.join(worktrees, "claims"))).toBe(true);
        expect(git(view.path, "rev-parse", "HEAD")).toBe(head);
        const changed = [...view.patch.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
        expect(changed).toHaveLength(25);
        expect(changed).not.toContain("LATER.md");
        expect(view.tree).toContain("file25.txt");
        expect(view.tree).not.toContain("LATER.md");
        expect(yield* run(reviewFileAt(view.path, head, "file3.txt"))).toBe("3\n");
        expect(yield* run(reviewFileAt(view.path, view.mergeBase, "file3.txt"))).toBeNull();
        // The person's own checkout stays where it was.
        expect(git(project, "rev-parse", "--abbrev-ref", "HEAD")).toBe(branchBefore);
        expect(git(project, "status", "--porcelain")).toBe("");

        // Opening it again reuses the same worktree.
        const again = yield* run(prepareReviewCheckout({ ...request, baseRef: "dev" }, worktrees));
        expect(again.path).toBe(view.path);

        yield* run(removeReviewCheckout({ folder: project, number: 7 }, worktrees));
        expect(NodeFS.existsSync(view.path)).toBe(false);
        expect(git(project, "for-each-ref", "refs/codeitoris")).toBe("");
        NodeFS.rmSync(temp, { recursive: true, force: true });
      }),
    60_000,
  );

  effectIt.effect("says so when the commit is not on the pull request", () =>
    Effect.gen(function* () {
      const { temp, project, worktrees } = setUp();
      const problem = yield* run(
        prepareReviewCheckout(
          {
            folder: project,
            repo: "acme/claims",
            number: 7,
            commit: "0".repeat(40),
            baseRef: "dev",
          },
          worktrees,
        ),
      ).pipe(Effect.flip);
      expect(problem.code).toBe("codeitoris.commit-missing");
      NodeFS.rmSync(temp, { recursive: true, force: true });
    }),
  );
});
