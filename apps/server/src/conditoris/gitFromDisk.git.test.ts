// @effect-diagnostics nodeBuiltinImport:off - the test builds throwaway repositories with plain fs and git.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import {
  answerFromDisk,
  makeDiskAnswers,
  nothingConfirmed,
  originUrlFromDisk,
} from "./gitFromDisk.ts";

let temp: string;
let checkout: string;
let worktree: string;

const git = (cwd: string, ...args: string[]) => {
  const { status, stdout } = NodeChildProcess.spawnSync("git", args, { cwd, encoding: "utf8" });
  return { exitCode: status, stdout };
};
const inCheckout = (...args: string[]) => {
  expect(git(checkout, ...args).exitCode, args.join(" ")).toBe(0);
};

beforeAll(() => {
  temp = NodeFS.realpathSync.native(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-disk-")),
  );
  checkout = NodePath.join(temp, "My repo");
  worktree = NodePath.join(temp, "tree");
  NodeFS.mkdirSync(NodePath.join(checkout, "src"), { recursive: true });
  inCheckout("init", "--quiet", "--initial-branch=main");
  inCheckout("config", "user.email", "test@example.com");
  inCheckout("config", "user.name", "Test");
  inCheckout("remote", "add", "origin", "https://github.com/acme/core.git");
  inCheckout("remote", "add", "a.fork", "https://github.com/person/core.git");
  inCheckout("config", "branch.feat/packed.t3-merge-base", "old");
  inCheckout("config", "--add", "branch.feat/packed.t3-merge-base", "release/1.2");
  inCheckout("commit", "--quiet", "--allow-empty", "-m", "one");
  inCheckout("branch", "feat/packed");
  inCheckout("update-ref", "refs/remotes/origin/main", "main");
  inCheckout("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  inCheckout("pack-refs", "--all");
  inCheckout("commit", "--quiet", "--allow-empty", "-m", "two");
  inCheckout("worktree", "add", "--quiet", "-b", "feat/tree", worktree);
  NodeFS.mkdirSync(NodePath.join(worktree, "src"));
});
afterAll(() => NodeFS.rmSync(temp, { recursive: true, force: true }));

const QUESTIONS = [
  "rev-parse --is-inside-work-tree --show-toplevel --git-common-dir",
  "rev-parse --git-common-dir --show-toplevel",
  "rev-parse --git-common-dir",
  "rev-parse --absolute-git-dir",
  "rev-parse --show-prefix",
  "rev-parse --git-path index",
  "rev-parse --path-format=absolute --git-path HEAD",
  "rev-parse HEAD",
  "rev-parse --symbolic-full-name HEAD",
  "rev-parse --verify --quiet HEAD^{commit}",
  "rev-parse --verify refs/heads/main^{commit}",
  "rev-parse --verify refs/heads/feat/packed^{commit}",
  "rev-parse --verify --quiet refs/remotes/origin/HEAD^{commit}",
  "rev-parse --verify --quiet refs/heads/none^{commit}",
  "rev-parse --verify refs/heads/feat^{commit}",
  "rev-parse --symbolic-full-name --verify --end-of-options refs/remotes/origin/HEAD",
  "rev-parse --symbolic-full-name --verify --end-of-options refs/heads/feat/packed",
  "symbolic-ref --quiet HEAD",
  "symbolic-ref --short -q HEAD",
  "remote",
  "config --get branch.feat/packed.t3-merge-base",
  "config --get branch.feat/packed.gh-merge-base",
  "config --get remote.origin.URL",
].map((question) => question.split(" "));

/** Fails where the answer from disk differs from git's. Returns the questions left to git. */
async function leftToGit(cwd: string) {
  const left: string[] = [];
  for (const args of QUESTIONS) {
    const answer = await answerFromDisk({ cwd, args });
    if (answer === null) left.push(args.join(" "));
    else
      expect({ exitCode: answer.exitCode, stdout: answer.stdout }, args.join(" ")).toEqual(
        git(cwd, ...args),
      );
  }
  return left;
}

describe("answerFromDisk", () => {
  it("gives git's own answers in a checkout and a worktree", async () => {
    expect(await leftToGit(checkout)).toEqual([]);
    expect(await leftToGit(worktree)).toEqual([]);
    expect(await leftToGit(NodePath.join(worktree, "src"))).toEqual([]);
  });

  it("leaves paths relative to a folder inside a checkout to git", async () => {
    expect(await leftToGit(NodePath.join(checkout, "src"))).toEqual([
      "rev-parse --is-inside-work-tree --show-toplevel --git-common-dir",
      "rev-parse --git-common-dir --show-toplevel",
      "rev-parse --git-common-dir",
      "rev-parse --git-path index",
    ]);
  });

  it("gives git's own answers on a detached HEAD", async () => {
    git(worktree, "switch", "--quiet", "--detach");
    try {
      expect(await leftToGit(worktree)).toEqual([]);
    } finally {
      git(worktree, "switch", "--quiet", "feat/tree");
    }
  });

  it("asks git outside a repository, in a moved work tree, and for anything else", async () => {
    const args = ["rev-parse", "--show-toplevel"];
    expect(await answerFromDisk({ cwd: temp, args })).toBeNull();
    expect(await answerFromDisk({ cwd: NodePath.join(checkout, ".git"), args })).toBeNull();
    expect(await answerFromDisk({ cwd: checkout, args, env: { GIT_DIR: "/x" } })).toBeNull();
    expect(await answerFromDisk({ cwd: checkout, args: ["rev-parse", "main"] })).toBeNull();
    expect(await answerFromDisk({ cwd: checkout, args: ["status"] })).toBeNull();
    inCheckout("config", "core.worktree", worktree);
    try {
      expect(await answerFromDisk({ cwd: checkout, args })).toBeNull();
    } finally {
      git(temp, `--git-dir=${checkout}/.git`, "config", "--unset", "core.worktree");
    }
  });

  it("leaves a setting written with quotes or escapes to git", async () => {
    const args = ["config", "--get", "branch.odd.t3-merge-base"];
    inCheckout("config", "branch.odd.t3-merge-base", "a # b");
    try {
      expect(await answerFromDisk({ cwd: checkout, args })).toBeNull();
    } finally {
      inCheckout("config", "--remove-section", "branch.odd");
    }
  });

  it("reads a checkout's origin", async () => {
    expect(await originUrlFromDisk(checkout)).toBe("https://github.com/acme/core.git");
    expect(await originUrlFromDisk(worktree)).toBe("https://github.com/acme/core.git");
    expect(await originUrlFromDisk(temp)).toBeNull();
  });
});

describe("makeDiskAnswers", () => {
  const asker = (platform: NodeJS.Platform) => {
    const throughDisk = makeDiskAnswers(platform, nothingConfirmed());
    let launches = 0;
    const ask = (args: string[], reply = git(checkout, ...args)) =>
      throughDisk(
        { cwd: checkout, args },
        {
          fromDisk: ({ exitCode, stdout }) => ({ exitCode, stdout }),
          outcome: ({ exitCode, stdout }) => ({ exitCode: exitCode ?? -1, stdout }),
        },
        Effect.sync((): { exitCode: number | null; stdout: string } => {
          launches++;
          return reply;
        }),
      );
    return { ask, launches: () => launches };
  };
  const main = ["rev-parse", "--verify", "refs/heads/main^{commit}"];
  const packed = ["rev-parse", "--verify", "refs/heads/feat/packed^{commit}"];

  effectIt.effect("asks git once for each form of question, then answers from disk", () =>
    Effect.gen(function* () {
      const { ask, launches } = asker("win32");
      yield* ask(main);
      expect(yield* ask(packed)).toEqual(git(checkout, ...packed));
      expect(launches()).toBe(1);
      yield* ask(["symbolic-ref", "--quiet", "HEAD"]);
      expect(launches()).toBe(2);
    }),
  );

  effectIt.effect("keeps asking git while the two disagree, as when git refuses to open it", () =>
    Effect.gen(function* () {
      const { ask, launches } = asker("win32");
      const refusal = { exitCode: 128, stdout: "" };
      expect(yield* ask(main, refusal)).toEqual(refusal);
      expect(yield* ask(main, refusal)).toEqual(refusal);
      expect(launches()).toBe(2);
    }),
  );

  effectIt.effect("always asks git where starting it is cheap", () =>
    Effect.gen(function* () {
      const { ask, launches } = asker("linux");
      yield* ask(main);
      yield* ask(main);
      expect(launches()).toBe(2);
    }),
  );
});
