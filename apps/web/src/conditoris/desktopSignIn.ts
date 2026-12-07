/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  CODEITORIS_DESKTOP_GLOBAL,
  type CodeitorisDesktopBridge,
} from "@conditoris/client/desktopBridge";
import type { CallbackOutcome, CodeitorisStatus } from "@conditoris/client/localApi";

import { codeitorisApi } from "./codeitorisApi";

type SignInApi = Pick<
  typeof codeitorisApi,
  "startSignIn" | "cancelSignIn" | "signInReturnAddress" | "returnSignIn"
>;

interface SignInDeps {
  readonly api: SignInApi;
  readonly bridge: CodeitorisDesktopBridge | null;
  readonly openInBrowser: (url: string) => void;
  /** Called once the desktop has handed the browser's answer to the server. */
  readonly onHandedOver: () => void;
}

function desktopBridge(): CodeitorisDesktopBridge | null {
  const bridge: unknown = Reflect.get(window, CODEITORIS_DESKTOP_GLOBAL);
  return bridge === undefined ? null : (bridge as CodeitorisDesktopBridge);
}

const HANDOFF_FAILED: CallbackOutcome = {
  signedIn: false,
  message: "Codeitoris could not finish signing in. Go back to Codeitoris and try again.",
};

let listening: string | null = null;

async function handOver(deps: SignInDeps, bridge: CodeitorisDesktopBridge, state: string) {
  let outcome: CallbackOutcome | null = null;
  try {
    const result = await bridge.awaitSignInReturn(state);
    if (result !== null) outcome = await deps.api.returnSignIn({ state, result });
  } catch {
    outcome = HANDOFF_FAILED;
  } finally {
    if (listening === state) listening = null;
    await bridge.finishSignInReturn(state, outcome).catch(() => undefined);
    deps.onHandedOver();
  }
}

/**
 * Starts a sign-in. In the desktop app the browser returns to the app on this machine, which hands
 * the code to the environment server wherever that runs. Elsewhere the server listens itself.
 */
export async function startCodeitorisSignIn(
  deps: Omit<SignInDeps, "bridge"> & { readonly bridge?: CodeitorisDesktopBridge | null },
): Promise<CodeitorisStatus> {
  const bridge = deps.bridge === undefined ? desktopBridge() : deps.bridge;
  if (bridge === null) {
    const status = await deps.api.startSignIn();
    if (status.signIn.phase === "waiting") deps.openInBrowser(status.signIn.authorizeUrl);
    return status;
  }
  const { redirectUri } = await deps.api.signInReturnAddress();
  const listener = await bridge.openSignInReturn(redirectUri);
  listening = listener.state;
  const status = await deps.api.startSignIn(listener).catch(async (error: unknown) => {
    await bridge.finishSignInReturn(listener.state, null);
    throw error;
  });
  if (status.signIn.phase !== "waiting") {
    await bridge.finishSignInReturn(listener.state, null);
    return status;
  }
  deps.openInBrowser(status.signIn.authorizeUrl);
  void handOver({ ...deps, bridge }, bridge, listener.state);
  return status;
}

export async function cancelCodeitorisSignIn(
  api: Pick<SignInApi, "cancelSignIn"> = codeitorisApi,
  bridge: CodeitorisDesktopBridge | null = desktopBridge(),
): Promise<CodeitorisStatus> {
  const state = listening;
  listening = null;
  if (bridge !== null && state !== null) await bridge.finishSignInReturn(state, null);
  return api.cancelSignIn();
}
