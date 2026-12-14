import type { ProjectView } from "@conditoris/client/memory";

import { loadCatalogProjects } from "../memberAccess";
import { useBackendData } from "../useBackendData";

const NO_SERVERS: ReadonlyArray<ProjectView> = [];
const loadServers = (signedIn: boolean) =>
  signedIn ? loadCatalogProjects() : Promise.resolve(NO_SERVERS);

/**
 * The server projects the member can see: the global project and each network's. Empty while
 * loading, signed out, or when the backend can't be read.
 */
export function useServers(signedIn: boolean): ReadonlyArray<ProjectView> {
  const { state } = useBackendData(signedIn, loadServers);
  return state.kind === "loaded" ? state.data : NO_SERVERS;
}
