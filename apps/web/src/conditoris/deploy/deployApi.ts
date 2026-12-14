import { type DeployClient, makeDeployClient } from "@conditoris/client/deploy";

import { callBackend, decodeWith } from "../codeitorisApi";

export type DeployApi = DeployClient;

const backendDeployApi: DeployApi = makeDeployClient((method, path, decode, options) =>
  callBackend(method, path, decodeWith(decode), options),
);

export type DeploySource = "sample" | "backend";

/**
 * Where the deploy pages read from: the backend, unless a dev build was started with
 * `VITE_DEPLOY_SAMPLE=1`.
 */
export function deploySource(dev: boolean, sampleFlag: unknown): DeploySource {
  return dev && sampleFlag === "1" ? "sample" : "backend";
}

export const DEPLOY_DATA_SOURCE = deploySource(
  import.meta.env.DEV,
  import.meta.env.VITE_DEPLOY_SAMPLE,
);

function sampleDeployApi(): DeployApi {
  // A dynamic import behind the dev flag, so a production bundle never carries the fixtures.
  const load = () => import("./deployStub").then((module) => module.stubDeployApi);
  return {
    actions: () => load().then((api) => api.actions()),
    action: (id) => load().then((api) => api.action(id)),
    confirm: (id, request) => load().then((api) => api.confirm(id, request)),
    schedule: (id, startAt) => load().then((api) => api.schedule(id, startAt)),
    watch: (id) => load().then((api) => api.watch(id)),
    proposeRollback: (request) => load().then((api) => api.proposeRollback(request)),
    releaseState: (network) => load().then((api) => api.releaseState(network)),
    overview: () => load().then((api) => api.overview()),
    releases: (network) => load().then((api) => api.releases(network)),
    promotion: (releaseId) => load().then((api) => api.promotion(releaseId)),
    signal: (releaseId, environment) => load().then((api) => api.signal(releaseId, environment)),
    reclassify: (releaseId) => load().then((api) => api.reclassify(releaseId)),
    acceptClassification: (releaseId) => load().then((api) => api.acceptClassification(releaseId)),
    releaseContent: (network, release) =>
      load().then((api) => api.releaseContent(network, release)),
    changelog: (releaseId) => load().then((api) => api.changelog(releaseId)),
    draftChangelog: (releaseId) => load().then((api) => api.draftChangelog(releaseId)),
    saveChangelog: (releaseId, text) => load().then((api) => api.saveChangelog(releaseId, text)),
  };
}

export const deployApi: DeployApi =
  import.meta.env.DEV && import.meta.env.VITE_DEPLOY_SAMPLE === "1"
    ? sampleDeployApi()
    : backendDeployApi;
