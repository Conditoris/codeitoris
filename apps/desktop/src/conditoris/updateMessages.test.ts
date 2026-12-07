import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as ElectronUpdater from "../electron/ElectronUpdater.ts";
import * as DesktopUpdates from "../updates/DesktopUpdates.ts";
import { flushCallbacks, makeHarness } from "../updates/updatesTestHarness.ts";
import { CHECKSUM_MISMATCH_MESSAGE, describeDownloadFailure } from "./updateMessages.ts";

// builder-util-runtime's newError sets the code on a plain Error.
const checksumError = () =>
  Object.assign(new Error("sha512 checksum mismatch, expected abc==, got def=="), {
    code: "ERR_CHECKSUM_MISMATCH",
  });

const downloadFailingWith = (cause: unknown) =>
  makeHarness({
    downloadUpdate: Effect.fail(
      new ElectronUpdater.ElectronUpdaterDownloadUpdateError({ channel: "latest", cause }),
    ),
  });

const downloadedState = (harness: ReturnType<typeof makeHarness>) =>
  Effect.scoped(
    Effect.gen(function* () {
      const updates = yield* DesktopUpdates.DesktopUpdates;
      yield* updates.configure;
      harness.emit("update-available", { version: "1.2.4" });
      yield* flushCallbacks;
      const result = yield* updates.download;
      assert.isFalse(result.completed);
      return yield* updates.getState;
    }),
  ).pipe(Effect.provide(Layer.merge(TestClock.layer(), harness.layer)));

describe("describeDownloadFailure", () => {
  it("replaces a checksum mismatch with a plain message", () => {
    assert.equal(describeDownloadFailure("raw", checksumError()), CHECKSUM_MISMATCH_MESSAGE);
  });

  it("finds a checksum mismatch wrapped in another error", () => {
    const wrapped = new Error("download failed", { cause: checksumError() });
    assert.equal(describeDownloadFailure("raw", wrapped), CHECKSUM_MISMATCH_MESSAGE);
  });

  it("keeps upstream's message for any other failure", () => {
    assert.equal(
      describeDownloadFailure("raw", Object.assign(new Error("x"), { code: "ERR_UPDATER_X" })),
      "raw",
    );
    assert.equal(describeDownloadFailure("raw", "net::ERR_INTERNET_DISCONNECTED"), "raw");
    assert.equal(describeDownloadFailure("raw", null), "raw");
  });

  it("stops at a cause chain that loops", () => {
    const looped: { cause?: unknown } = {};
    looped.cause = looped;
    assert.equal(describeDownloadFailure("raw", looped), "raw");
  });
});

describe("a download that fails its hash check", () => {
  it.effect("says so in the update state and can be retried", () =>
    Effect.gen(function* () {
      const state = yield* downloadedState(downloadFailingWith(checksumError()));
      assert.equal(state.errorContext, "download");
      assert.equal(state.message, CHECKSUM_MISMATCH_MESSAGE);
      assert.isTrue(state.canRetry);
    }),
  );

  it.effect("leaves a dropped download's message as upstream writes it", () =>
    Effect.gen(function* () {
      const state = yield* downloadedState(
        downloadFailingWith(new Error("net::ERR_CONTENT_LENGTH_MISMATCH")),
      );
      assert.equal(state.errorContext, "download");
      assert.include(state.message ?? "", "ERR_CONTENT_LENGTH_MISMATCH");
      assert.isTrue(state.canRetry);
    }),
  );
});
