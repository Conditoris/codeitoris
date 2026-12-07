import type { CodeitorisDesktopBridge } from "@conditoris/client/desktopBridge";
import type { CallbackOutcome, CodeitorisStatus } from "@conditoris/client/localApi";
import { describe, expect, it, vi } from "vite-plus/test";

import { startCodeitorisSignIn } from "./desktopSignIn";

const AUTHORIZE_URL = "https://platform.example.com/oauth/authorize?state=s";
const LISTENER = { redirectUri: "http://127.0.0.1:5123/callback", state: "state-from-desktop" };

const statusWith = (signIn: CodeitorisStatus["signIn"]): CodeitorisStatus => ({
  backendUrl: "https://backend.example.com",
  account: { state: "signed-out", endedReason: null },
  reachability: null,
  signIn,
});
const WAITING = statusWith({ phase: "waiting", authorizeUrl: AUTHORIZE_URL, expiresAt: "" });

function fakes(started: CodeitorisStatus = WAITING) {
  const outcome: CallbackOutcome = { signedIn: true, message: "Signed in as Ada." };
  const api = {
    startSignIn: vi.fn(async () => started),
    cancelSignIn: vi.fn(async () => statusWith({ phase: "idle" })),
    signInReturnAddress: vi.fn(async () => ({ redirectUri: "http://127.0.0.1/callback" })),
    returnSignIn: vi.fn(async () => outcome),
  };
  const bridge = {
    openSignInReturn: vi.fn(async () => LISTENER),
    awaitSignInReturn: vi.fn(async () => ({ _tag: "Code" as const, code: "ada" })),
    finishSignInReturn: vi.fn(async () => undefined),
  } satisfies CodeitorisDesktopBridge;
  return { api, bridge, outcome };
}

describe("startCodeitorisSignIn", () => {
  it("lets the server listen when there is no desktop app", async () => {
    const { api } = fakes();
    const openInBrowser = vi.fn();
    await startCodeitorisSignIn({ api, bridge: null, openInBrowser, onHandedOver: vi.fn() });
    expect(api.startSignIn).toHaveBeenCalledWith();
    expect(api.signInReturnAddress).not.toHaveBeenCalled();
    expect(openInBrowser).toHaveBeenCalledWith(AUTHORIZE_URL);
  });

  it("listens in the desktop app and hands the server only the address, state and code", async () => {
    const { api, bridge, outcome } = fakes();
    const openInBrowser = vi.fn();
    const handedOver = Promise.withResolvers<void>();
    await startCodeitorisSignIn({
      api,
      bridge,
      openInBrowser,
      onHandedOver: handedOver.resolve,
    });
    await handedOver.promise;

    expect(bridge.openSignInReturn).toHaveBeenCalledWith("http://127.0.0.1/callback");
    expect(api.startSignIn).toHaveBeenCalledWith(LISTENER);
    expect(openInBrowser).toHaveBeenCalledWith(AUTHORIZE_URL);
    expect(api.returnSignIn).toHaveBeenCalledWith({
      state: LISTENER.state,
      result: { _tag: "Code", code: "ada" },
    });
    expect(bridge.finishSignInReturn).toHaveBeenCalledWith(LISTENER.state, outcome);
  });

  it("closes the listener when the server does not start waiting", async () => {
    const failed = statusWith({ phase: "failed", reason: "backend-error", message: "No." });
    const { api, bridge } = fakes(failed);
    const openInBrowser = vi.fn();
    const status = await startCodeitorisSignIn({
      api,
      bridge,
      openInBrowser,
      onHandedOver: vi.fn(),
    });
    expect(status).toBe(failed);
    expect(openInBrowser).not.toHaveBeenCalled();
    expect(bridge.finishSignInReturn).toHaveBeenCalledWith(LISTENER.state, null);
  });

  it("tells the browser tab when the handoff fails", async () => {
    const { api, bridge } = fakes();
    api.returnSignIn.mockRejectedValueOnce(new Error("409"));
    const handedOver = Promise.withResolvers<void>();
    await startCodeitorisSignIn({
      api,
      bridge,
      openInBrowser: vi.fn(),
      onHandedOver: handedOver.resolve,
    });
    await handedOver.promise;
    expect(bridge.finishSignInReturn).toHaveBeenCalledWith(
      LISTENER.state,
      expect.objectContaining({ signedIn: false }),
    );
  });
});
