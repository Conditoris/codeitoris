import type { SkillDiskView, SkillFileState, SkillSyncView } from "@conditoris/client/memory";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { git, gitHubReposIn, type SessionRepo } from "./backendSessionOpen.ts";

const MAX_PROJECTS = 200;

/** A name the backend sends becomes a folder name, so it must not climb out of the skills folder. */
export const isSafeSkillName = (name: string) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);

export function skillFileState(expected: string, actual: string | null): SkillFileState {
  if (actual === null) return "missing";
  return actual === expected ? "current" : "differs";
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

/** Every GitHub repository checked out in these folders or in a git worktree of them. */
export const localRepos = Effect.fn("Codeitoris.localRepos")(function* (
  folders: ReadonlyArray<string>,
) {
  const roots = new Set<string>();
  for (const folder of folders.slice(0, MAX_PROJECTS)) {
    roots.add(folder);
    const listed = yield* git(folder, ["worktree", "list", "--porcelain"]);
    for (const path of worktreePaths(listed ?? "")) roots.add(path);
  }
  const found = yield* Effect.forEach([...roots], gitHubReposIn, { concurrency: 4 });
  const byPath = new Map<string, SessionRepo>();
  for (const repo of found.flat()) byPath.set(repo.path, repo);
  return [...byPath.values()];
});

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
  const read = (file: string) =>
    fileSystem.readFileString(file).pipe(Effect.orElseSucceed(() => null));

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
