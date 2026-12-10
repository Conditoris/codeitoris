import {
  ChangelogDraft,
  type ConfirmRequest,
  DeployOverview,
  PendingAction,
} from "@conditoris/client/deploy";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

export interface DeployApi {
  readonly overview: (network: string) => Promise<DeployOverview>;
  /** Every pending action on the networks where the viewer holds `deploy`. */
  readonly actions: () => Promise<ReadonlyArray<PendingAction>>;
  readonly action: (id: string) => Promise<PendingAction>;
  readonly confirm: (id: string, request: ConfirmRequest) => Promise<PendingAction>;
  /** Raises the requirement to two confirmers. Nothing can lower it again. */
  readonly askSecondConfirmer: (id: string) => Promise<PendingAction>;
  /** Asks the proposing session to propose an expired action again. */
  readonly askAgentAgain: (id: string) => Promise<void>;
  readonly changelog: (releaseId: string) => Promise<ChangelogDraft>;
  readonly saveChangelog: (releaseId: string, text: string) => Promise<ChangelogDraft>;
}

const decodeOverview = decodeWith(Schema.decodeUnknownSync(DeployOverview));
const decodeAction = decodeWith(Schema.decodeUnknownSync(PendingAction));
const decodeActions = decodeWith(Schema.decodeUnknownSync(Schema.Array(PendingAction)));
const decodeChangelog = decodeWith(Schema.decodeUnknownSync(ChangelogDraft));
const ignore = () => undefined;

const actionPath = (id: string, rest = "") => `/actions/${encodeURIComponent(id)}${rest}`;
const changelogPath = (releaseId: string) => `/releases/${encodeURIComponent(releaseId)}/changelog`;

const backendDeployApi: DeployApi = {
  // TODO(api): route of the Deploy tab's state panel. #50
  overview: (network) =>
    callBackend("GET", `/deploy/${encodeURIComponent(network)}`, decodeOverview),
  // TODO(api): route that lists the viewer's pending actions. #50
  actions: () => callBackend("GET", "/actions", decodeActions, { query: { open: "1" } }),
  // TODO(api): route of one pending action. #50
  action: (id) => callBackend("GET", actionPath(id), decodeAction),
  // TODO(api): route of the confirm call. #50
  confirm: (id, request) =>
    callBackend("POST", actionPath(id, "/confirm"), decodeAction, { body: request }),
  // TODO(api): route that raises the requirement. #50
  askSecondConfirmer: (id) =>
    callBackend("POST", actionPath(id, "/second-confirmer"), decodeAction),
  // TODO(api): route that sends an expired action back to its session. #50
  askAgentAgain: (id) => callBackend("POST", actionPath(id, "/ask-again"), ignore),
  // TODO(api): route of a release's changelog. #50
  changelog: (releaseId) => callBackend("GET", changelogPath(releaseId), decodeChangelog),
  saveChangelog: (releaseId, text) =>
    callBackend("PUT", changelogPath(releaseId), decodeChangelog, { body: { text } }),
};

// TODO(api): set to true once the routes above exist. #50
const BACKEND_ROUTES_READY = false;

export type DeploySource = "sample" | "backend" | "off";

/**
 * Where the deploy pages read from. Sample data only ever loads in a dev build. A production build
 * without the backend routes has no deploy pages at all.
 */
export function deploySource(dev: boolean, backendReady: boolean): DeploySource {
  if (backendReady) return "backend";
  return dev ? "sample" : "off";
}

export const DEPLOY_DATA_SOURCE = deploySource(import.meta.env.DEV, BACKEND_ROUTES_READY);

/** False in a production build until the backend routes exist, which hides the tab and banner. */
export const DEPLOY_PAGES_ON = DEPLOY_DATA_SOURCE !== "off";

function sampleDeployApi(): DeployApi {
  // A dynamic import behind the dev flag, so a production bundle never carries the fixtures.
  const load = () => import("./deployStub").then((module) => module.stubDeployApi);
  return {
    overview: (network) => load().then((api) => api.overview(network)),
    actions: () => load().then((api) => api.actions()),
    action: (id) => load().then((api) => api.action(id)),
    confirm: (id, request) => load().then((api) => api.confirm(id, request)),
    askSecondConfirmer: (id) => load().then((api) => api.askSecondConfirmer(id)),
    askAgentAgain: (id) => load().then((api) => api.askAgentAgain(id)),
    changelog: (releaseId) => load().then((api) => api.changelog(releaseId)),
    saveChangelog: (releaseId, text) => load().then((api) => api.saveChangelog(releaseId, text)),
  };
}

export const deployApi: DeployApi =
  import.meta.env.DEV && !BACKEND_ROUTES_READY ? sampleDeployApi() : backendDeployApi;
