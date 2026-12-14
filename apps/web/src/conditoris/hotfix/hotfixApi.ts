import { type HotfixClient, makeHotfixClient } from "@conditoris/client/hotfix";

import { callBackend, decodeWith } from "../codeitorisApi";
import { type DeployApi, deployApi } from "../deploy/deployApi";

/** The hotfix routes, and the pending action routes its approvals and rollbacks go through. */
export type HotfixApi = HotfixClient & Pick<DeployApi, "action" | "confirm">;

const backendHotfixApi: HotfixApi = {
  ...makeHotfixClient((method, path, decode, options) =>
    callBackend(method, path, decodeWith(decode), options),
  ),
  action: (id) => deployApi.action(id),
  confirm: (id, request) => deployApi.confirm(id, request),
};

function sampleHotfixApi(): HotfixApi {
  // A dynamic import behind the dev flag, so a production bundle never carries the fixtures.
  const load = () => import("./hotfixStub").then((module) => module.stubHotfixApi);
  return {
    hotfixes: () => load().then((api) => api.hotfixes()),
    hotfix: (id) => load().then((api) => api.hotfix(id)),
    start: (request) => load().then((api) => api.start(request)),
    deploy: (id, request) => load().then((api) => api.deploy(id, request)),
    cancel: (id) => load().then((api) => api.cancel(id)),
    rollBack: (id) => load().then((api) => api.rollBack(id)),
    action: (id) => load().then((api) => api.action(id)),
    confirm: (id, request) => load().then((api) => api.confirm(id, request)),
  };
}

export const hotfixApi: HotfixApi =
  import.meta.env.DEV && import.meta.env.VITE_DEPLOY_SAMPLE === "1"
    ? sampleHotfixApi()
    : backendHotfixApi;
