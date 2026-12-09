import type { FolderRepoView } from "@conditoris/client/tickets";

import { codeitorisApi } from "./codeitorisApi";
import { useBackendData } from "./useBackendData";

const loadFolderRepos = () => codeitorisApi.folderRepos();

/** Which repository each local folder holds; empty until the environment server answers. */
export function useFolderRepos(): ReadonlyArray<FolderRepoView> {
  const { state } = useBackendData(null, loadFolderRepos);
  return state.kind === "loaded" ? state.data : [];
}
