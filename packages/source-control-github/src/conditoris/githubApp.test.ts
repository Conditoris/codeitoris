import { assert, it } from "@effect/vitest";
import { CODEITORIS_GITHUB_APP } from "@t3tools/shared/conditoris/githubApp";

import { APP_SIGN_IN } from "../shared/definition.ts";

it("signs in through the Codeitoris GitHub App, not T3's", () => {
  assert.equal(APP_SIGN_IN.appName, CODEITORIS_GITHUB_APP.name);
  assert.equal(
    APP_SIGN_IN.installUrl,
    `https://github.com/apps/${CODEITORIS_GITHUB_APP.slug}/installations/new`,
  );
  assert.notInclude(APP_SIGN_IN.installUrl, "t3-code");
  assert.deepEqual(APP_SIGN_IN.hosts, ["github.com"]);
});
