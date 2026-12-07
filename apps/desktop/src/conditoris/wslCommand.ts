import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const WRITE_TIMEOUT = Duration.seconds(15);

/** Runs `args` through wsl.exe and reports how it ended; never fails. */
export const runWslCommand = (args: ReadonlyArray<string>, stdin: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const handle = yield* spawner.spawn(
        ChildProcess.make("wsl.exe", args, {
          stdin: Stream.make(new TextEncoder().encode(stdin)),
          stdout: "ignore",
          stderr: "pipe",
          killSignal: "SIGTERM",
          forceKillAfter: Duration.seconds(1),
        }),
      );
      const [stderr, exitCode] = yield* Effect.all(
        [Stream.runCollect(handle.stderr), handle.exitCode],
        { concurrency: "unbounded" },
      );
      return {
        exitCode: Number(exitCode),
        stderr: Buffer.concat(stderr).toString("utf8").trim().slice(-500),
      };
    }),
  ).pipe(
    Effect.timeoutOption(WRITE_TIMEOUT),
    Effect.map(Option.getOrElse(() => ({ exitCode: -1, stderr: "timed out" }))),
    Effect.catch((error) => Effect.succeed({ exitCode: -1, stderr: error.message })),
  );
