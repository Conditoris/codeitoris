import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { readManagedPolicy, WindowsRegistry } from "@t3tools/shared/managedPolicyFile";

import * as ManagedPolicy from "../policy/ManagedPolicy.ts";

const noRegistry = Layer.succeed(
  WindowsRegistry,
  WindowsRegistry.of({ readMachineKey: () => Effect.undefined }),
);

// A sync that renames a setting or driver this policy names would stop Codeitoris from starting.
it.layer(Layer.merge(NodeServices.layer, noRegistry))("Codeitoris built-in policy", (it) => {
  it.effect("applies on a machine with no policy and passes the server's checks", () =>
    Effect.gen(function* () {
      const found = yield* readManagedPolicy("linux");
      assert.isDefined(found);
      const policy = yield* ManagedPolicy.fromDocument(found!.source, found!.document);
      const limits = policy.summary?.limits;

      assert.sameMembers(
        [...(policy.summary?.lockedSettings ?? [])],
        ["workflowsEnabled", "agentFeedback"],
      );
      assert.deepEqual(policy.settings.applyLocks(policy.settings.defaults).agentFeedback, {
        mode: "off",
      });
      assert.deepEqual(limits?.providers?.allowedDrivers?.map(String), ["claudeAgent"]);
      assert.isFalse(limits?.webhookTasks);
      assert.isFalse(limits?.telemetry);
      assert.isFalse(limits?.connect);
    }),
  );
});
