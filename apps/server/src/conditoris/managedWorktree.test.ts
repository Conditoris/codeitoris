// @effect-diagnostics nodeBuiltinImport:off - the check follows real folders and links on disk.
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import { makeIsInManagedWorktree } from "./managedWorktree.ts";

let base: string;
let worktrees: string;

beforeEach(async () => {
  base = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "codeitoris-managed-"));
  worktrees = NodePath.join(base, "worktrees");
  await NodeFSP.mkdir(worktrees);
});
afterEach(() => NodeFSP.rm(base, { recursive: true, force: true }));

const check = (folder: string) =>
  Effect.gen(function* () {
    const isInManagedWorktree = yield* makeIsInManagedWorktree;
    return yield* isInManagedWorktree(folder);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        ServerConfig.layerTest(base, base),
        ServerSettings.layerTest({ worktreesDirectory: worktrees }),
      ).pipe(Layer.provideMerge(NodeServices.layer)),
    ),
    Effect.runPromise,
  );

async function folder(...segments: ReadonlyArray<string>) {
  const made = NodePath.join(base, ...segments);
  await NodeFSP.mkdir(made, { recursive: true });
  return made;
}

it("knows a worktree and a project's folder inside one", async () => {
  const project = await folder("worktrees", "projects", "t3-1", "Shared code");
  expect(await check(NodePath.dirname(project))).toBe(true);
  expect(await check(project)).toBe(true);
});

it("refuses folders above a worktree and outside the worktree folder", async () => {
  expect(await check(await folder("worktrees", "projects"))).toBe(false);
  expect(await check(worktrees)).toBe(false);
  expect(await check(await folder("private", "a", "b"))).toBe(false);
});

it("refuses a path that leaves the worktree", async () => {
  const worktree = await folder("worktrees", "projects", "t3-1");
  const outside = await folder("private");
  await NodeFSP.symlink(outside, NodePath.join(worktree, "link"), "junction");
  expect(await check(NodePath.join(worktree, "link"))).toBe(false);
  expect(await check([worktree, "..", "..", "..", "private"].join(NodePath.sep))).toBe(false);
});
