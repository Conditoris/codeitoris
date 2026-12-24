import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { describe, expect } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import { makeFolderRepos } from "./folderRepos.ts";

const output = (stdout: string | null) => ({
  stdout: stdout === null ? "" : `${stdout}\n`,
  stderr: "",
  code: ChildProcessSpawner.ExitCode(stdout === null ? 128 : 0),
  timedOut: false,
  stdoutTruncated: false,
  stderrTruncated: false,
  stdoutInvalidUtf8: false,
  stderrInvalidUtf8: false,
});

describe("makeFolderRepos", () => {
  effectIt.effect("names each folder's GitHub origin and asks git once per folder", () =>
    Effect.gen(function* () {
      const origins: Record<string, string> = {
        "/work/north/server": "git@github.com:acme/core.git",
        "/work/north/mirror": "https://gitlab.com/acme/mirror",
      };
      const asked: string[] = [];
      const runner = ProcessRunner.ProcessRunner.of({
        run: ({ args }) => {
          const [, directory = "", ...command] = args;
          asked.push(directory);
          return Effect.succeed(
            output(
              command.join(" ") === "remote get-url origin" ? (origins[directory] ?? null) : null,
            ),
          );
        },
      });
      const folderRepos = makeFolderRepos();
      const folders = ["/work/north/server", "/work/north/mirror", "/work/north/notes"];
      const first = yield* folderRepos(folders).pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, runner),
      );
      yield* folderRepos(folders).pipe(Effect.provideService(ProcessRunner.ProcessRunner, runner));

      expect(first).toEqual([{ folder: "/work/north/server", name: "acme/core" }]);
      expect(asked).toEqual([...folders, "/work/north/notes"]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  effectIt.effect("names a checkout after git was too slow to answer for it once", () =>
    Effect.gen(function* () {
      let slow = true;
      const runner = ProcessRunner.ProcessRunner.of({
        run: () =>
          Effect.succeed({
            ...output(slow ? null : "git@github.com:acme/core.git"),
            timedOut: slow,
          }),
      });
      const folderRepos = makeFolderRepos();
      const ask = folderRepos(["/work/north/server"]).pipe(
        Effect.provideService(ProcessRunner.ProcessRunner, runner),
      );
      expect(yield* ask).toEqual([]);
      slow = false;
      expect(yield* ask).toEqual([{ folder: "/work/north/server", name: "acme/core" }]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
