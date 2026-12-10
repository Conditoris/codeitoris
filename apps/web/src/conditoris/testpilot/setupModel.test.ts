import type { TestPilotStatus } from "@conditoris/client/testpilot";
import { describe, expect, it } from "vite-plus/test";

import { isBusy, isSetUp, setupSteps } from "./setupModel";

const status = (change: Partial<TestPilotStatus> = {}): TestPilotStatus => ({
  platformSupported: true,
  launcherFound: true,
  prism: { state: "found", path: "C:/Tools/prismlauncher.exe" },
  signIn: { state: "idle" },
  accounts: {
    state: "loaded",
    accounts: [{ name: "SampleAlex", uuid: "u-1", microsoft: true }],
    reportError: null,
  },
  instances: [],
  ...change,
});

const summary = (value: TestPilotStatus) =>
  setupSteps(value).map((step) => [step.id, step.status, step.action?.id ?? null]);

describe("setupSteps", () => {
  it("waits on each step until the one before it is done", () => {
    expect(summary(status({ launcherFound: false }))).toEqual([
      ["launcher", "todo", "check"],
      ["prism", "next", null],
      ["sign-in", "next", null],
    ]);
  });

  it("offers the install, shows its progress and a retry after a failure", () => {
    expect(summary(status({ prism: { state: "missing", pinned: "12.0.0" } }))[1]).toEqual([
      "prism",
      "todo",
      "install",
    ]);
    const installing = setupSteps(
      status({ prism: { state: "installing", percent: 40, megabytes: 48.2 } }),
    )[1];
    expect(installing).toMatchObject({
      status: "working",
      progress: 40,
      action: { id: "cancel-install" },
    });
    expect(installing?.detail).toBe("Downloading: 40% of 48.2 MB.");
    expect(summary(status({ prism: { state: "failed", message: "sha256" } }))[1]).toEqual([
      "prism",
      "failed",
      "install",
    ]);
  });

  it("offers the sign-in again after a cancel, and is done once a Microsoft account exists", () => {
    const noAccounts = { state: "loaded" as const, accounts: [], reportError: null };
    expect(summary(status({ signIn: { state: "cancelled" }, accounts: noAccounts }))[2]).toEqual([
      "sign-in",
      "todo",
      "sign-in",
    ]);
    expect(summary(status())[2]).toEqual(["sign-in", "done", "sign-in"]);
    expect(summary(status({ signIn: { state: "open" } }))[2]).toEqual([
      "sign-in",
      "working",
      "cancel-sign-in",
    ]);
  });
});

describe("isSetUp and isBusy", () => {
  it("needs a Microsoft account, not an offline one", () => {
    expect(isSetUp(status())).toBe(true);
    const offline = {
      state: "loaded" as const,
      accounts: [{ name: "Offline", uuid: "u-2", microsoft: false }],
      reportError: null,
    };
    expect(isSetUp(status({ accounts: offline }))).toBe(false);
  });

  it("follows a download, a sign-in and a starting game closely", () => {
    expect(isBusy(status())).toBe(false);
    expect(isBusy(status({ signIn: { state: "open" } }))).toBe(true);
    expect(
      isBusy(
        status({
          instances: [
            {
              id: "tp-1",
              account: "SampleAlex",
              phase: "starting",
              connection: null,
              address: null,
              error: null,
            },
          ],
        }),
      ),
    ).toBe(true);
  });
});
