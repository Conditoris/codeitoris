import * as Schema from "effect/Schema";

import { type BackendCall, PendingActionView } from "./deploy.ts";
import { MoveStep } from "./pipeline.ts";

/**
 * Bodies of the backend's `/v1/hotfixes` routes: a fix that starts from what production runs now and
 * goes out without waiting for `dev`. See plan section 8.10.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const HotfixRisk = Schema.Struct({
  level: Schema.Literals(["low", "risky"]),
  /** One plain line each, the backend's own rules first. */
  reasons: Schema.Array(Schema.String),
  confirmers: Schema.Number,
});
export type HotfixRisk = typeof HotfixRisk.Type;

export const HotfixBranch = Schema.Struct({
  repo: Schema.String,
  /** `hotfix/<network>-<release>-<n>`, the release being what production ran. */
  branch: Schema.String,
  /** The commit production runs, which the branch starts from. */
  base: Schema.String,
});
export type HotfixBranch = typeof HotfixBranch.Type;

export const HotfixPull = Schema.Struct({
  repo: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  author: Schema.String,
  into: Schema.String,
  state: Schema.Literals(["open", "merged", "closed"]),
});
export type HotfixPull = typeof HotfixPull.Type;

export const HotfixState = Schema.Literals([
  /** Branches exist and the fix is being written or reviewed. */
  "fixing",
  /** The fix is merged into the hotfix branch and its image is building. */
  "building",
  /** Built, and waiting for someone to choose the check and deploy it. */
  "ready",
  "checking",
  "approval",
  "deploying",
  "live",
  "failed",
  "cancelled",
  /** Production went back to what it ran before the hotfix. */
  "rolled-back",
]);
export type HotfixState = typeof HotfixState.Type;

export const HotfixView = Schema.Struct({
  id: Schema.String,
  network: Schema.String,
  broken: Schema.String,
  /** What the fix does, once there is a pull request. */
  title: optional(Schema.String),
  state: HotfixState,
  servers: Schema.String,
  branches: Schema.Array(HotfixBranch),
  pulls: Schema.Array(HotfixPull),
  /** Null until there is a fix to read. */
  risk: optional(HotfixRisk),
  /** The written reason, when it skips the staging check. */
  skipStaging: optional(Schema.String),
  steps: Schema.Array(MoveStep),
  action: optional(PendingActionView),
  /** The pull requests that bring a live fix back into `main` and `dev`. */
  back: Schema.Array(HotfixPull),
  startedBy: Schema.String,
  createdAt: Schema.String,
  attention: optional(Schema.String),
  /** The id of the chat thread the fix is worked on in, so another device finds it. */
  thread: optional(Schema.String),
  /**
   * Whether production may run any of it. Short of `live`, a deploy stopped partway, and the hotfix
   * holds its network until it is rolled back or deployed everywhere. Absent means false.
   */
  onProduction: Schema.optionalKey(Schema.Boolean),
});
export type HotfixView = typeof HotfixView.Type;

export interface HotfixRequest {
  readonly network: string;
  readonly broken: string;
  /** Repositories the fix touches, as `owner/name`. Needed when there is no pull request. */
  readonly repos?: ReadonlyArray<string>;
  /** An existing pull request, as `owner/name#46`. Its commits are brought onto the hotfix branch. */
  readonly pull?: string;
  /** The id of the chat thread the fix is worked on in. At most 200 characters. */
  readonly thread?: string;
}

export interface HotfixDeployRequest {
  /** At least 10 characters. Leave it out to run the short check on staging first. */
  readonly skipStaging?: string;
}

const decodeHotfix = Schema.decodeUnknownSync(HotfixView);
const decodeAction = Schema.decodeUnknownSync(PendingActionView);
const decodeHotfixes = Schema.decodeUnknownSync(Schema.Array(HotfixView));

const hotfixPath = (id: string, rest = "") => `/hotfixes/${encodeURIComponent(id)}${rest}`;

export function makeHotfixClient(call: BackendCall) {
  return {
    /** Open ones, and those not yet back in `dev`, newest first. */
    hotfixes: () => call("GET", "/hotfixes", decodeHotfixes),
    hotfix: (id: string) => call("GET", hotfixPath(id), decodeHotfix),
    /** Makes the branches. 409 while another hotfix of the network is open. */
    start: (request: HotfixRequest) => call("POST", "/hotfixes", decodeHotfix, { body: request }),
    /** Runs the short check, or asks for the approval at once when it skips staging. */
    deploy: (id: string, request: HotfixDeployRequest) =>
      call("POST", hotfixPath(id, "/deploy"), decodeHotfix, { body: request }),
    /** Before it goes live, and while no production slot runs it. */
    cancel: (id: string) => call("POST", hotfixPath(id, "/cancel"), decodeHotfix),
    /**
     * Once it is ready, live or failed while production runs some of it: proposes putting back what
     * its servers ran before, every slot in one approval. Nothing restarts until the returned action is confirmed.
     */
    rollBack: (id: string) => call("POST", hotfixPath(id, "/rollback"), decodeAction),
  };
}

export type HotfixClient = ReturnType<typeof makeHotfixClient>;
