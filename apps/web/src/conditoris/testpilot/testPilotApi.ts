import {
  AccountsView,
  LiveStateView,
  LiveView,
  MachineView,
  TESTPILOT_LOCAL_PREFIX,
  TestPilotStatus,
} from "@conditoris/client/testpilot";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as PrimaryEnvironmentHttpLayer from "../../environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "../../environments/primary/target";
import { callBackend, decodeWith, send } from "../codeitorisApi";

const decodeStatus = decodeWith(Schema.decodeUnknownSync(TestPilotStatus));
const decodeAccounts = decodeWith(Schema.decodeUnknownSync(AccountsView));
const decodeMachine = decodeWith(Schema.decodeUnknownSync(MachineView));
const decodeLive = decodeWith(Schema.decodeUnknownSync(LiveView));
const decodeLiveState = decodeWith(Schema.decodeUnknownSync(LiveStateView));

const local = (path: string) => `${TESTPILOT_LOCAL_PREFIX}${path}`;

/** One JPEG from this environment's server, or null when there is none to show. */
function fetchJpeg(path: string, query: Record<string, string>, signal: AbortSignal) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client.execute(
        HttpClientRequest.get(resolvePrimaryEnvironmentHttpUrl(local(path), query)),
      );
      if (response.status !== 200) return null;
      return new Blob([yield* response.arrayBuffer], { type: "image/jpeg" });
    }).pipe(
      Effect.provide(PrimaryEnvironmentHttpLayer.layer),
      Effect.orElseSucceed(() => null),
    ),
    { signal },
  );
}

export const testPilotApi = {
  status: () => send("GET", local("/status")).then(decodeStatus),
  installLauncher: () => send("POST", local("/launcher/install")).then(decodeStatus),
  cancelLauncherInstall: () => send("POST", local("/launcher/install/cancel")).then(decodeStatus),
  checkPrism: () => send("POST", local("/prism/check")).then(decodeStatus),
  installPrism: () => send("POST", local("/prism/install")).then(decodeStatus),
  cancelInstall: () => send("POST", local("/prism/install/cancel")).then(decodeStatus),
  signIn: () => send("POST", local("/sign-in")).then(decodeStatus),
  cancelSignIn: () => send("POST", local("/sign-in/cancel")).then(decodeStatus),
  refreshAccounts: () => send("POST", local("/accounts/refresh")).then(decodeStatus),
  accounts: () => callBackend("GET", "/testpilot/accounts", decodeAccounts),
  setInstanceCap: (instanceCap: number) =>
    callBackend("PUT", "/testpilot/machine", decodeMachine, { body: { instanceCap } }),
  live: () => callBackend("GET", "/testpilot/live", decodeLive),
  liveState: (uuid: string) =>
    callBackend("GET", `/testpilot/live/${encodeURIComponent(uuid)}/state`, decodeLiveState),
  localFrame: (instance: string, signal: AbortSignal) =>
    fetchJpeg("/frame", { instance, width: "854" }, signal),
  remoteFrame: (account: string, signal: AbortSignal) =>
    fetchJpeg("/remote-frame", { account }, signal),
};

/**
 * Reads a local client's motion JPEG until it ends, is aborted, or sends nothing for `idleMs`.
 * Resolves true when it delivered at least one chunk.
 */
export function readLocalStream(
  instance: string,
  options: {
    readonly signal: AbortSignal;
    readonly idleMs: number;
    readonly onChunk: (chunk: Uint8Array) => void;
  },
): Promise<boolean> {
  let delivered = false;
  return Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const response = yield* client.execute(
        HttpClientRequest.get(
          resolvePrimaryEnvironmentHttpUrl(local("/stream"), { instance, fps: "30", width: "854" }),
        ),
      );
      if (response.status !== 200) return false;
      yield* response.stream.pipe(
        Stream.timeoutOrElse({ duration: options.idleMs, orElse: () => Stream.empty }),
        Stream.runForEach((chunk) =>
          Effect.sync(() => {
            delivered = true;
            options.onChunk(chunk);
          }),
        ),
      );
      return delivered;
    }).pipe(
      Effect.provide(PrimaryEnvironmentHttpLayer.layer),
      Effect.orElseSucceed(() => delivered),
    ),
    { signal: options.signal },
  ).catch(() => delivered);
}
