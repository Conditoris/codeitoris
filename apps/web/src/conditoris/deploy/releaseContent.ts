import { deployApi } from "./deployApi";

const KEY_SEPARATOR = "\u0000";

/** A `useBackendData` key for one release's contents, which `loadReleaseContent` takes. */
export const releaseKey = (network: string, release: string) =>
  `${network}${KEY_SEPARATOR}${release}`;

export function loadReleaseContent(key: string) {
  const [network = "", release = ""] = key.split(KEY_SEPARATOR);
  return deployApi.releaseContent(network, release);
}
