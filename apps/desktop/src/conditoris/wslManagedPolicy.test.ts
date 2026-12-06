// @effect-diagnostics nodeBuiltinImport:off - one case runs the write script through a real POSIX shell.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, describe, it } from "@effect/vitest";
import { ManagedPolicyDocument } from "@t3tools/contracts";
import {
  CODEITORIS_DEFAULT_POLICY,
  withCodeitorisDefaultPolicy,
} from "@t3tools/shared/conditoris/defaultManagedPolicy";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";
import { makeIsAvailable } from "../wsl/DesktopWslEnvironment.ts";
import {
  buildWslPolicyWriteArgs,
  WSL_POLICY_JSON,
  WSL_POLICY_PATH,
  writeWslPolicy,
} from "./wslManagedPolicy.ts";

const decodePolicyJson = Schema.decodeEffect(Schema.fromJsonString(ManagedPolicyDocument));

const fakeSpawner = (exitCode: number, onSpawn: (command: ChildProcess.Command) => void) =>
  ChildProcessSpawner.make((command) => {
    onSpawn(command);
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        stdout: Stream.empty,
        stderr: Stream.empty,
        all: Stream.empty,
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
        exitStatus: Effect.succeed({
          _tag: "Exited",
          code: ChildProcessSpawner.ExitCode(exitCode),
        }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        stdin: Sink.drain,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
        unref: Effect.succeed(Effect.void),
      }),
    );
  });

const isAvailableWith = (read: DesktopManagedPolicy.DesktopManagedPolicy["Service"]["read"]) =>
  makeIsAvailable("win32", "/windows").pipe(
    Effect.provide(
      Layer.mergeAll(
        FileSystem.layerNoop({
          exists: (path) => Effect.succeed(path === "/windows/System32/wsl.exe"),
        }),
        Path.layer,
        Layer.succeed(DesktopManagedPolicy.DesktopManagedPolicy, { read }),
      ),
    ),
    // Every reg.exe query succeeds, so the WSL service counts as installed.
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      fakeSpawner(0, () => {}),
    ),
  );

describe("WSL availability under the built-in policy", () => {
  it.effect("offers WSL when only the built-in policy applies", () =>
    Effect.gen(function* () {
      assert.isTrue(yield* isAvailableWith(Effect.succeed(withCodeitorisDefaultPolicy(undefined))));
    }),
  );

  it.effect("keeps WSL off under a deployed policy, even one equal to the built-in", () =>
    Effect.gen(function* () {
      const deployed = yield* decodePolicyJson(WSL_POLICY_JSON);
      assert.isFalse(
        yield* isAvailableWith(
          Effect.succeed(
            withCodeitorisDefaultPolicy({ source: "/test/policy.json", document: deployed }),
          ),
        ),
      );
    }),
  );
});

describe("writeWslPolicy", () => {
  it.effect("writes the built-in policy to the path the Linux server reads", () =>
    Effect.gen(function* () {
      assert.strictEqual(WSL_POLICY_PATH, "/etc/t3code/policy.json");
      assert.deepStrictEqual(yield* decodePolicyJson(WSL_POLICY_JSON), CODEITORIS_DEFAULT_POLICY);
    }),
  );

  it.effect("runs as root without a login shell and pipes the policy on stdin", () =>
    Effect.gen(function* () {
      const spawned: Array<ChildProcess.Command> = [];
      yield* writeWslPolicy("Ubuntu").pipe(
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          fakeSpawner(0, (command) => spawned.push(command)),
        ),
      );

      assert.lengthOf(spawned, 1);
      const [command] = spawned;
      assert(command?._tag === "StandardCommand");
      assert.strictEqual(command.command, "wsl.exe");
      assert.deepStrictEqual(command.args.slice(0, 6), [
        "-d",
        "Ubuntu",
        "-u",
        "root",
        "--exec",
        "sh",
      ]);
      assert.deepStrictEqual(command.args.slice(-2), ["/etc/t3code", "/etc/t3code/policy.json"]);
      const stdin = command.options.stdin;
      assert(Stream.isStream(stdin));
      const chunks = yield* Stream.runCollect(stdin);
      assert.strictEqual(Buffer.concat(chunks).toString("utf8"), WSL_POLICY_JSON);
    }),
  );

  it.effect("does not fail the launch when the write fails", () =>
    writeWslPolicy(null).pipe(
      Effect.provideService(
        ChildProcessSpawner.ChildProcessSpawner,
        fakeSpawner(1, () => {}),
      ),
    ),
  );

  const hasSh = NodeChildProcess.spawnSync("sh", ["-c", "command -v mktemp"]).status === 0;

  it.skipIf(!hasSh)("replaces an edited policy file with the built-in one", () => {
    const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "codeitoris-wsl-policy-"));
    try {
      const dir = `${root.replaceAll("\\", "/")}/etc/t3code`;
      const target = `${dir}/policy.json`;
      NodeFS.mkdirSync(dir, { recursive: true });
      NodeFS.writeFileSync(target, '{"schemaVersion":1,"organization":"Edited"}');
      const args = buildWslPolicyWriteArgs(null);
      const script = args[args.indexOf("-c") + 1]!;

      const result = NodeChildProcess.spawnSync("sh", ["-c", script, "sh", dir, target], {
        input: WSL_POLICY_JSON,
        encoding: "utf8",
      });

      assert.strictEqual(result.status, 0, result.stderr);
      assert.strictEqual(NodeFS.readFileSync(target, "utf8"), WSL_POLICY_JSON);
      assert.deepStrictEqual(NodeFS.readdirSync(dir), ["policy.json"]);
    } finally {
      NodeFS.rmSync(root, { recursive: true, force: true });
    }
  });
});
