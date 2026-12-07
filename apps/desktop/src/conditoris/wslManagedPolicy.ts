import { ManagedPolicyDocument } from "@t3tools/contracts";
import {
  CODEITORIS_DEFAULT_POLICY,
  isDeployedPolicy,
} from "@t3tools/shared/conditoris/defaultManagedPolicy";
import { managedPolicyPath } from "@t3tools/shared/managedPolicyFile";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { DesktopWslEnvironment } from "../wsl/DesktopWslEnvironment.ts";

const WRITE_TIMEOUT = Duration.seconds(15);

/**
 * A deployed policy keeps WSL off, as upstream does: the user is root in their distro and could
 * change any policy there. The built-in one only hides features, so WSL stays on with a copy.
 */
export const policyAllowsWsl = (found: Parameters<typeof isDeployedPolicy>[0]): boolean =>
  !isDeployedPolicy(found);

export const WSL_POLICY_PATH = managedPolicyPath("linux");

export const WSL_POLICY_JSON = `${JSON.stringify(
  Schema.encodeSync(ManagedPolicyDocument)(CODEITORIS_DEFAULT_POLICY),
  null,
  2,
)}\n`;

// The paths go in as arguments so the script needs no quoting. Writing beside the target and
// renaming means the server never reads half a file.
const WRITE_SCRIPT = [
  "set -e",
  'mkdir -p "$1"',
  'tmp=$(mktemp "$1/.policy.XXXXXX")',
  "trap 'rm -f \"$tmp\"' EXIT",
  'cat > "$tmp"',
  'chmod 644 "$tmp"',
  'mv -f "$tmp" "$2"',
].join("\n");

export const buildWslPolicyWriteArgs = (distro: string | null): ReadonlyArray<string> => [
  ...(distro ? ["-d", distro] : []),
  "-u",
  "root",
  "--exec",
  "sh",
  "-c",
  WRITE_SCRIPT,
  "sh",
  WSL_POLICY_PATH.slice(0, WSL_POLICY_PATH.lastIndexOf("/")),
  WSL_POLICY_PATH,
];

const runWrite = (distro: string | null) =>
  Effect.scoped(
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const handle = yield* spawner.spawn(
        ChildProcess.make("wsl.exe", buildWslPolicyWriteArgs(distro), {
          stdin: Stream.make(new TextEncoder().encode(WSL_POLICY_JSON)),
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

/**
 * Write the built-in policy to the path a Linux server reads, as root, before each WSL launch,
 * so a policy someone edited in the distro is replaced again.
 */
export const writeWslPolicy = Effect.fn("codeitoris.wsl.writePolicy")(function* (
  distro: string | null,
) {
  const result = yield* runWrite(distro);
  if (result.exitCode === 0) return;
  // The server in WSL falls back to its own built-in copy, so a failed write is not fatal.
  yield* Effect.logWarning("Could not write the Codeitoris policy into WSL.", {
    distro,
    path: WSL_POLICY_PATH,
    exitCode: result.exitCode,
    detail: result.stderr,
  });
});

type WslEnvironment = DesktopWslEnvironment["Service"];

/** Write the policy before each step that launches a server in WSL, from the staged runtime or the mounted tree. */
export const withWslPolicy = Effect.fn("codeitoris.wsl.withPolicy")(function* <E, R>(
  make: Effect.Effect<WslEnvironment, E, R>,
): Effect.fn.Return<WslEnvironment, E, R | ChildProcessSpawner.ChildProcessSpawner> {
  const service = yield* make;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const write = (distro: string | null) =>
    writeWslPolicy(distro).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
    );
  return {
    ...service,
    prepareRuntime: (distro, archive, t3Home) =>
      write(distro).pipe(Effect.andThen(service.prepareRuntime(distro, archive, t3Home))),
    ensureNodePty: (distro, linuxAppRoot, options) =>
      write(distro).pipe(Effect.andThen(service.ensureNodePty(distro, linuxAppRoot, options))),
  } satisfies WslEnvironment;
});
