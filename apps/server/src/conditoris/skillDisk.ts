import type { SkillDiskView, SkillFileState, SkillSyncView } from "@conditoris/client/memory";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { git, gitHubReposIn, type SessionRepo } from "./backendSessionOpen.ts";

const MAX_PROJECTS = 200;
// Git runs several times per folder, and the Skills page asks on every open.
const REPO_CACHE_MS = 30_000;

/** A name the backend sends becomes a folder name, so it must not climb out of the skills folder. */
export const isSafeSkillName = (name: string) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);

/** What reading a skill file gave: its text, nothing there, or an error other than not found. */
export type SkillFileRead = string | "missing" | { readonly unreadable: string };

export function skillFileState(expected: string, read: SkillFileRead): SkillFileState {
  if (read === "missing") return "missing";
  if (typeof read !== "string") return "unknown";
  return read === expected ? "current" : "differs";
}

/** The worktree paths `git worktree list --porcelain` prints, the main one first. */
export function worktreePaths(porcelain: string): ReadonlyArray<string> {
  return porcelain
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim())
    .filter((path) => path !== "");
}

/** Where Claude Code looks for the member's own skills. */
export const userSkillsFolder = Effect.gen(function* () {
  const path = yield* Path.Path;
  const environment = yield* HostProcess.Environment;
  const home = yield* HostProcess.HomeDirectory;
  return path.join(
    path.resolve(environment.CLAUDE_CONFIG_DIR ?? path.join(home, ".claude")),
    "skills",
  );
});

/** Every GitHub repository checked out in the folder or in a git worktree of it. */
const reposOfFolder = Effect.fn("Codeitoris.reposOfFolder")(function* (folder: string) {
  const listed = yield* git(folder, ["worktree", "list", "--porcelain"]);
  const roots = new Set([folder, ...worktreePaths(listed ?? "")]);
  const found = yield* Effect.forEach([...roots], gitHubReposIn, { concurrency: 4 });
  return found.flat();
});

/**
 * `reposOfFolder` with each folder's answer kept for 30 seconds, so opening the Skills page
 * again soon after does not run git once more per project.
 */
export function makeLocalRepos(ttlMs = REPO_CACHE_MS) {
  const cache = new Map<
    string,
    { readonly at: number; readonly repos: ReadonlyArray<SessionRepo> }
  >();
  const cached = Effect.fnUntraced(function* (folder: string) {
    const now = yield* Clock.currentTimeMillis;
    const hit = cache.get(folder);
    if (hit !== undefined && now - hit.at < ttlMs) return hit.repos;
    const repos = yield* reposOfFolder(folder);
    cache.set(folder, { at: now, repos });
    return repos;
  });
  return Effect.fn("Codeitoris.localRepos")(function* (folders: ReadonlyArray<string>) {
    const found = yield* Effect.forEach(folders.slice(0, MAX_PROJECTS), cached, {
      concurrency: 4,
    });
    const byPath = new Map<string, SessionRepo>();
    for (const repo of found.flat()) byPath.set(repo.path, repo);
    return [...byPath.values()];
  });
}

/**
 * Compares each skill the backend wants on disk with the file at its place: the user's skills
 * folder for a `user` skill, `.claude/skills` in each local checkout of its repos for a
 * `worktree` one. Only reads, since writing them is the sync's job.
 */
export const skillDisk = Effect.fn("Codeitoris.skillDisk")(function* (
  skills: ReadonlyArray<SkillSyncView>,
  userFolder: string,
  repos: ReadonlyArray<SessionRepo>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = (file: string): Effect.Effect<SkillFileRead> =>
    fileSystem.readFileString(file).pipe(
      Effect.catchTags({
        PlatformError: (error) =>
          Effect.succeed<SkillFileRead>(
            error.reason._tag === "NotFound" ? "missing" : { unreadable: error.message },
          ),
      }),
    );

  return yield* Effect.forEach(
    skills.filter((skill) => isSafeSkillName(skill.name)),
    Effect.fnUntraced(function* (skill) {
      const wanted = new Set(skill.repos.map((name) => name.toLowerCase()));
      const folders =
        skill.target === "user"
          ? [userFolder]
          : repos
              .filter((repo) => wanted.has(repo.name.toLowerCase()))
              .map((repo) => path.join(repo.path, ".claude", "skills"));
      const files = yield* Effect.forEach(folders, (folder) => {
        const file = path.join(folder, skill.name, "SKILL.md");
        return read(file).pipe(
          Effect.map((actual) => ({ path: file, state: skillFileState(skill.content, actual) })),
        );
      });
      return {
        id: skill.id,
        name: skill.name,
        target: skill.target,
        files,
      } satisfies SkillDiskView;
    }),
    { concurrency: 8 },
  );
});
