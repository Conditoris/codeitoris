import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { CodeitorisConnection } from "../CodeitorisConnection.ts";
import { TestPilotBridge } from "./bridge.ts";
import { type LauncherCommand, locateLauncher, runLauncher } from "./launcher.ts";
import { installLauncher } from "./launcherInstall.ts";
import type { RunLauncher } from "./setup.ts";

export class TestPilotService extends Context.Service<
  TestPilotService,
  { readonly bridge: TestPilotBridge }
>()("t3/conditoris/testpilot/service/TestPilotService") {}

const signalOf = (options: { readonly timeoutMs?: number; readonly signal?: AbortSignal }) => {
  const signals = [
    ...(options.timeoutMs === undefined ? [] : [AbortSignal.timeout(options.timeoutMs)]),
    ...(options.signal === undefined ? [] : [options.signal]),
  ];
  return signals.length === 0 ? {} : { signal: AbortSignal.any(signals) };
};

/** The bridge, with the launcher found on each use so one installed later is picked up. */
export const layer = Layer.effect(
  TestPilotService,
  Effect.gen(function* () {
    const connection = yield* CodeitorisConnection;
    const env = yield* HostProcess.Environment;
    const platform = yield* HostProcess.Platform;
    const services = yield* Effect.context<never>();
    const runFork = Effect.runForkWith(services);
    const runPromise = Effect.runPromiseWith(services);
    const launcher = (): LauncherCommand | null => {
      const file = locateLauncher(env, platform);
      return file === null ? null : { file, prefix: [] };
    };
    const run: RunLauncher = (args, runOptions = {}) => {
      const command = launcher();
      if (command === null) return Promise.resolve(null);
      return runLauncher(command, args, {
        env,
        platform,
        ...(runOptions.onLine === undefined ? {} : { onLine: runOptions.onLine }),
        ...signalOf(runOptions),
      });
    };
    const bridge = new TestPilotBridge({
      session: () => runPromise(connection.activeSession),
      fetch: globalThis.fetch,
      runLauncher: run,
      installLauncher: (signal) => installLauncher(env, signal),
      platformSupported: platform === "win32",
      launcherFound: () => launcher() !== null,
      logError: (message, cause) => void runFork(Effect.logWarning(message, { cause })),
    });
    yield* Effect.addFinalizer(() => Effect.sync(() => bridge.close()));
    return TestPilotService.of({ bridge });
  }),
);
