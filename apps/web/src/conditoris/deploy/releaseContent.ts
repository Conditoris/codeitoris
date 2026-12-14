import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";
import { holds, loadMemberAccess } from "../memberAccess";
import { deployApi } from "./deployApi";

const KEY_SEPARATOR = "\u0000";

/**
 * Refuses a blank part of a key before any request, so a link that names no network or release
 * shows an error instead of asking the backend about nothing.
 */
function whenNamed<A>(parts: Readonly<Record<string, string>>, load: () => Promise<A>) {
  const blank = Object.entries(parts).find(([, value]) => value.trim() === "");
  return blank === undefined
    ? load()
    : Promise.reject(
        new Error(`The link names no ${blank[0]}. Open it again from the State page.`),
      );
}

/** A `useBackendData` key for one release's contents, which `loadReleaseContent` takes. */
export const releaseKey = (network: string, release: string) =>
  `${network}${KEY_SEPARATOR}${release}`;

export function loadReleaseContent(key: string) {
  const [network = "", release = ""] = key.split(KEY_SEPARATOR);
  return whenNamed({ network, release }, () => deployApi.releaseContent(network, release));
}

/** The network's line on its Details page, or null when the member can't deploy it. */
export const loadNetworkOverview = (network: string) =>
  whenNamed({ network }, () =>
    deployApi.overview().then((all) => all.find((one) => one.network === network) ?? null),
  );

export const loadNetworkReleases = (network: string) =>
  whenNamed({ network }, () => deployApi.releases(network));

export const loadCanDeploy = (network: string) =>
  whenNamed({ network }, () =>
    loadMemberAccess().then(({ access }) => holds(access, "deploy", network)),
  );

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
  return whenNamed({ release: releaseId }, () =>
    deployApi
      .signal(releaseId, environment === "production" ? "production" : "staging")
      .catch(absentOn(409)),
  );
}

/** Null for a release no promotion set made. */
export const loadPromotion = (releaseId: string) =>
  whenNamed({ release: releaseId }, () => deployApi.promotion(releaseId).catch(absentOn(404)));

/** Null before a draft exists. */
export const loadChangelog = (releaseId: string) =>
  whenNamed({ release: releaseId }, () => deployApi.changelog(releaseId).catch(absentOn(404)));

export const loadAction = (actionId: string) =>
  whenNamed({ action: actionId }, () => deployApi.action(actionId));
