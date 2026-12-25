import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { useRouter } from "@tanstack/react-router";

import { useRightPanelStore } from "~/rightPanelStore";
import { filesystemEnvironment } from "~/state/filesystem";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";

import { IDE_PATH } from "./ideThread";
import { relativeToFolder } from "./liveActivity";
import { openFileIn } from "./openTabs";
import { CHAT_VIEW_STATE, chatFilesOpenInIde } from "./sessionView";

export interface ChatFile {
  readonly threadRef: ScopedThreadRef;
  /** The folder the thread works in, or undefined while it is unknown. */
  readonly folder: string | undefined;
  readonly path: string;
  readonly line: number | undefined;
}

/** `path` inside `folder`, or null for a file the IDE page can't show: it reads one folder. */
export function pathInFolder({ folder, path }: Pick<ChatFile, "folder" | "path">) {
  if (folder === undefined || path.startsWith("~")) return null;
  const relative = relativeToFolder(path, folder);
  return relative === null || relative === "." || relative.split("/").includes("..")
    ? null
    : relative;
}

/**
 * Opens a file linked in a chat on the IDE page. A folder, a file outside the thread's own folder,
 * and every file of a person who chose the chat view open in the chat view's panel.
 */
export function useOpenChatFile() {
  const router = useRouter({ warn: false });
  const getMetadata = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    reportFailure: false,
    refresh: true,
  });

  return async (file: ChatFile) => {
    const { threadRef, folder, path, line } = file;
    const { environmentId, threadId } = threadRef;
    const pathname = router?.state.location.pathname;
    const onIdePage = pathname === IDE_PATH;
    const openInPanel = () => {
      useRightPanelStore.getState().openFile(threadRef, path, line);
      // The IDE page has no such panel, so the chat view shows it.
      if (onIdePage) {
        void router.navigate({
          to: "/$environmentId/$threadId",
          params: { environmentId, threadId },
          state: CHAT_VIEW_STATE,
        });
      }
    };
    const relative = pathInFolder(file);
    if (
      relative === null ||
      folder === undefined ||
      pathname === undefined ||
      !(onIdePage || chatFilesOpenInIde(pathname))
    ) {
      openInPanel();
      return;
    }
    const metadata = await getMetadata({
      environmentId,
      input: { paths: [resolveWorkspaceFilePath(relative, folder)] },
    });
    // Someone who moved to another page meanwhile stays there.
    if (router.state.location.pathname !== pathname) return;
    if (metadata._tag === "Success" && metadata.value.entries[0]?.kind === "directory") {
      openInPanel();
      return;
    }
    openFileIn(scopedThreadKey(threadRef), relative, line);
    void router.navigate({ to: IDE_PATH, search: { env: environmentId, thread: threadId } });
  };
}
