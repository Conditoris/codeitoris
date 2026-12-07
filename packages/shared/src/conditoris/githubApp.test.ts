import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as FeatureFlags from "../FeatureFlags.ts";
import { withCodeitorisGitHubAppFlag } from "./githubApp.ts";

it("leaves the flags alone while the app has no client ID", () => {
  assert.isUndefined(withCodeitorisGitHubAppFlag(undefined, ""));
  assert.equal(withCodeitorisGitHubAppFlag("tanstack_source", ""), "tanstack_source");
});

it("adds the client ID to an empty or existing list", () => {
  assert.equal(withCodeitorisGitHubAppFlag(undefined, "Iv23abc"), "github_app_client_id=Iv23abc");
  assert.equal(withCodeitorisGitHubAppFlag(" ", "Iv23abc"), "github_app_client_id=Iv23abc");
  assert.equal(
    withCodeitorisGitHubAppFlag("tanstack_source", "Iv23abc"),
    "tanstack_source,github_app_client_id=Iv23abc",
  );
});

it("keeps a client ID the environment already sets", () => {
  const list = "github_app_client_id=Iv23own,tanstack_source";
  assert.equal(withCodeitorisGitHubAppFlag(list, "Iv23abc"), list);
  assert.equal(
    withCodeitorisGitHubAppFlag(" github_app_client_id ", "Iv23abc"),
    " github_app_client_id ",
  );
});

it.effect("resolves to the app's client ID", () =>
  Effect.gen(function* () {
    const flags = yield* FeatureFlags.resolve(
      withCodeitorisGitHubAppFlag("tanstack_source", "Iv23abc"),
    );
    assert.deepStrictEqual(flags.githubAppClientId, Option.some("Iv23abc"));
    assert.isTrue(flags.tanstackSource);
  }),
);
