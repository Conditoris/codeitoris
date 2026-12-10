import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";
import { holds, loadMemberAccess } from "../memberAccess";
import { deployApi } from "./deployApi";

const KEY_SEPARATOR = "\u0000";

/** A `useBackendData` key for one release's contents, which `loadReleaseContent` takes. */
export const releaseKey = (network: string, release: string) =>
  `${network}${KEY_SEPARATOR}${release}`;

export function loadReleaseContent(key: string) {
  const [network = "", release = ""] = key.split(KEY_SEPARATOR);
  return deployApi.releaseContent(network, release);
}

/** The network's line on the Deploy tab, or null when the member can't deploy it. */
export const loadNetworkOverview = (network: string) =>
  deployApi.overview().then((all) => all.find((one) => one.network === network) ?? null);

export const loadNetworkReleases = (network: string) => deployApi.releases(network);

export const loadCanDeploy = (network: string) =>
  loadMemberAccess().then(({ access }) => holds(access, "deploy", network));

const isApiError = Schema.is(CodeitorisApiError);

/** Null when the backend says the release has no such thing, by `status`. */
const absentOn =
  (status: number) =>
  (error: unknown): null => {
    if (isApiError(error) && error.status === status) return null;
    throw error;
  };

/** A `useBackendData` key for a release's signal on one environment. */
export const signalKey = (releaseId: string, environment: "staging" | "production") =>
  `${releaseId}${KEY_SEPARATOR}${environment}`;

/** Null while the release has not reached the environment. */
export function loadSignal(key: string) {
  const [releaseId = "", environment] = key.split(KEY_SEPARATOR);
  return deployApi
    .signal(releaseId, environment === "production" ? "production" : "staging")
    .catch(absentOn(409));
}

/** Null for a release no promotion set made. */
export const loadPromotion = (releaseId: string) =>
  deployApi.promotion(releaseId).catch(absentOn(404));
