import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import { WorktreeView } from "@conditoris/client/worktree";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent } from "react";

import { decodeWith, send } from "../codeitorisApi";
import { useBackendData } from "../useBackendData";

const REFRESH_MS = 5_000;

const decodeWorktree = decodeWith(Schema.decodeUnknownSync(WorktreeView));

const loadWorktree = (folder: string | null): Promise<WorktreeView | null> =>
  folder === null
    ? Promise.resolve(null)
    : send("GET", `${LOCAL_API_PREFIX}/worktree`, undefined, { folder }).then(decodeWorktree);

/**
 * The repositories, branches and changes in a session's folder, read again every few seconds
 * while the window is in front, since agents change files without telling the page.
 */
export function useWorktree(folder: string | null) {
  const { state, reload } = useBackendData(folder, loadWorktree);
  const refresh = useEffectEvent(() => {
    if (document.visibilityState === "visible") void reload();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the folder's git status while the page is visible, because agents change files behind it.
  useEffect(() => {
    if (folder === null) return;
    const interval = window.setInterval(refresh, REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [folder]);
  return state;
}
