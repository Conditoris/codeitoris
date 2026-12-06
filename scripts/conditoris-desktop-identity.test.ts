import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import { createBuildConfig } from "./build-desktop-artifact.ts";
import {
  DESKTOP_APP_ID,
  DESKTOP_SCHEMES,
  withCodeitorisIdentity,
} from "./lib/conditoris/desktopIdentity.ts";

const releaseRepository = ConfigProvider.layer(
  ConfigProvider.fromEnv({ env: { GITHUB_REPOSITORY: "Conditoris/codeitoris" } }),
);

it.layer(NodeServices.layer)("withCodeitorisIdentity", (it) => {
  it.effect("leaves no upstream name, app id or scheme in an unsigned Windows release", () =>
    Effect.gen(function* () {
      const config = withCodeitorisIdentity(
        yield* createBuildConfig("win", "nsis", "1.2.3", false, false, undefined, undefined),
      );
      const json = JSON.stringify(config);

      assert.equal(config.appId, DESKTOP_APP_ID);
      assert.equal(config.productName, "Codeitoris");
      assert.notMatch(json, /T3[ -]Code|com\.t3tools|"t3code(-dev)?"/);
      assert.deepStrictEqual(config.publish, [
        { provider: "github", owner: "Conditoris", repo: "codeitoris", releaseType: "release" },
      ]);
      // electron-updater checks an update's signer only when the build names a publisher.
      assert.notProperty(config.win, "signtoolOptions");
      assert.notProperty(config.win, "azureSignOptions");
    }).pipe(Effect.provide(releaseRepository)),
  );

  it.effect("registers the Codeitoris deep link schemes on macOS and Linux", () =>
    Effect.gen(function* () {
      for (const platform of ["mac", "linux"] as const) {
        const config = withCodeitorisIdentity(
          yield* createBuildConfig(platform, "dir", "1.2.3", false, false, undefined, undefined),
        );
        const section = config[platform] as { protocols?: ReadonlyArray<{ schemes: unknown }> };
        assert.deepInclude(
          section.protocols?.map((protocol) => protocol.schemes),
          [...DESKTOP_SCHEMES],
        );
      }
    }).pipe(Effect.provide(releaseRepository)),
  );
});
