import { ManagedPolicyDocument } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

/** Where `t3 policy show` and the logs say the policy came from when no administrator set one. */
export const CODEITORIS_DEFAULT_POLICY_SOURCE = "Codeitoris built-in policy";

/**
 * The policy every Codeitoris build runs with unless an administrator deploys their own, which
 * then replaces it whole. It hides what Codeitoris does not offer instead of deleting the code:
 * only the Claude provider, no upstream workflows or webhook tasks, no T3 telemetry, no T3
 * Connect and no agent feedback, which reports to T3's team.
 */
export const CODEITORIS_DEFAULT_POLICY = Schema.decodeSync(ManagedPolicyDocument)(
  {
    schemaVersion: 1,
    organization: "Codeitoris",
    settings: {
      workflowsEnabled: { value: false, locked: true },
      agentFeedback: { value: { mode: "off" }, locked: true },
    },
    limits: {
      webhookTasks: false,
      telemetry: false,
      connect: false,
      providers: { allowedDrivers: ["claudeAgent"] },
    },
  },
  { onExcessProperty: "error" },
);

interface FoundPolicy {
  readonly source: string;
  readonly document: ManagedPolicyDocument;
}

// Typed as possibly undefined so readManagedPolicy keeps the result type its callers handle.
export function withCodeitorisDefaultPolicy<Found extends FoundPolicy>(
  found: Found | undefined,
): Found | FoundPolicy | undefined {
  return found ?? { source: CODEITORIS_DEFAULT_POLICY_SOURCE, document: CODEITORIS_DEFAULT_POLICY };
}

/** Whether an administrator deployed `found`, as opposed to it being the built-in policy. */
export function isDeployedPolicy(found: FoundPolicy | undefined): boolean {
  return found !== undefined && found.document !== CODEITORIS_DEFAULT_POLICY;
}
