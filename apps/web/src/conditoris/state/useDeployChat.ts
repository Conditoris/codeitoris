/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";

import { catalogueProjectOf } from "../ask/askModel";
import { offerToReplaceDraft } from "../ask/keptDraft";
import { sendWhenOpened } from "../chatStart/sendWhenOpened";
import { loadMemberAccess } from "../memberAccess";
import { skipRouting } from "../routing/draftRouting";
import { messageOf } from "../useBackendData";

/**
 * What the chat opens with. The backend gives its deploy tools only to a session opened with the
 * `deploy` role, so the agent is told to open one.
 */
export const deployChatPrompt = (message: string, context: string | null) =>
  [
    message,
    [
      ...(context === null ? [] : [context]),
      'First call session_open with role "deploy", which gives you the deploy tools.',
      "I approve anything you propose in Codeitoris.",
    ].join(" "),
  ].join("\n\n");

/**
 * Opens a chat with the deploy agent on a local project that belongs to one of `networks`, since
 * the backend refuses a deploy session in shared code alone, and sends the message once the chat
 * shows. Answers why it could not, or null.
 */
export function useDeployChat() {
  const localProjects = useProjects();
  const handleNewThread = useNewThreadHandler();

  return async (
    message: string,
    networks: ReadonlyArray<string>,
    context: string | null,
  ): Promise<string | null> => {
    try {
      const { access } = await loadMemberAccess();
      const project = localProjects.find((candidate) => {
        const network = catalogueProjectOf(candidate.repositoryIdentity, access.repoProjects);
        return candidate.isScratch !== true && network !== null && networks.includes(network);
      });
      if (project === undefined) {
        return "No project on this machine belongs to a network you can deploy, so the chat has nowhere to start.";
      }
      const prompt = deployChatPrompt(message, context);
      const opened = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
        prompt,
      });
      if (opened === null) return "Codeitoris could not open a new chat.";
      skipRouting(opened.draftId);
      // A draft with the person's own text keeps it, and that text is never sent for them.
      if (useComposerDraftStore.getState().getComposerDraft(opened.draftId)?.prompt === prompt) {
        sendWhenOpened(opened.draftId);
      } else {
        offerToReplaceDraft(opened.draftId, prompt, {
          projectTitle: project.title,
          action: "Replace it with your message",
        });
      }
      return null;
    } catch (error: unknown) {
      return messageOf(error);
    }
  };
}
