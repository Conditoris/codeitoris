/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";

import { useFolderRepos } from "../folderRepos";
import { startTarget } from "../tickets/ticketsModel";
import { messageOf } from "../useBackendData";

/**
 * Opens a worktree chat draft on the local checkout of `repos` with `prompt` in its composer, or
 * says why it could not. The member reads the prompt and sends it.
 */
export function useOpenSessionDraft() {
  const projects = useProjects().filter((project) => project.isScratch !== true);
  const folderRepos = useFolderRepos();
  const handleNewThread = useNewThreadHandler();

  const canOpen = (repos: ReadonlyArray<string>) =>
    startTarget(projects, repos, folderRepos) !== null;

  const open = async (repos: ReadonlyArray<string>, prompt: string): Promise<string | null> => {
    const target = startTarget(projects, repos, folderRepos);
    if (target === null) {
      return `No project on this machine holds ${repos.join(" and ") || "the repository"}.`;
    }
    const ref = scopeProjectRef(target.project.environmentId, target.project.id);
    const opened = await handleNewThread(ref, { envMode: "worktree", prompt }).catch(
      (cause: unknown) => messageOf(cause),
    );
    if (opened === null) return `Codeitoris could not open a chat in ${target.project.title}.`;
    if (typeof opened === "string") return opened;
    if (target.repositories !== null) {
      useComposerDraftStore
        .getState()
        .setDraftThreadContext(opened.draftId, { worktreeRepositories: target.repositories });
    }
    return null;
  };

  return { canOpen, open };
}
