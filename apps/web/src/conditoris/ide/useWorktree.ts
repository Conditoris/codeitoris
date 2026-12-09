import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import { WorktreeView } from "@conditoris/client/worktree";
import * as Schema from "effect/Schema";
import { useEffect, useEffectEvent, useRef } from "react";

import { decodeWith, send } from "../codeitorisApi";
import { useBackendData } from "../useBackendData";

const REFRESH_MS = 5_000;

const decodeWorktree = decodeWith(Schema.decodeUnknownSync(WorktreeView));

const loadWorktree = (folder: string | null): Promise<WorktreeView | null> =>
  folder === null
    ? Promise.resolve(null)
    : send("GET", `${LOCAL_API_PREFIX}/worktree`, undefined, { folder }).then(decodeWorktree);

/**
 * The repositories, branches and changes in a session's folder. Agents change files without
 * telling the page, so it reads them again every few seconds while the window is visible, one
 * read at a time, and once more when the window comes back.
 */
export function useWorktree(folder: string | null) {
  const { state, reload } = useBackendData(folder, loadWorktree);
  const inFlight = useRef(false);
  const refresh = useEffectEvent(() => {
    if (inFlight.current || document.visibilityState !== "visible") return;
    inFlight.current = true;
    void reload().finally(() => {
      inFlight.current = false;
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the folder's git status while the page is visible, because agents change files behind it.
  useEffect(() => {
    if (folder === null) return;
    const interval = window.setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [folder]);
  return state;
}
