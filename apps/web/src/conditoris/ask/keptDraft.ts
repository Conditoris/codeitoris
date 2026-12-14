/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { toastManager } from "~/components/ui/toast";
import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";

/**
 * A draft that already has text keeps it when a new chat opens with `prompt`. This offers to put the
 * prompt in its place, and does nothing when the prompt is already there.
 */
export function offerToReplaceDraft(
  draftId: DraftId,
  prompt: string,
  { projectTitle, action }: { readonly projectTitle: string; readonly action: string },
) {
  const drafts = useComposerDraftStore.getState();
  if (drafts.getComposerDraft(draftId)?.prompt === prompt) return;
  const id = toastManager.add({
    type: "info",
    title: "Your draft was kept",
    description: `The chat in ${projectTitle} already had text in it.`,
    timeout: 0,
    actionProps: {
      children: action,
      onClick: () => {
        toastManager.close(id);
        useComposerDraftStore.getState().setPrompt(draftId, prompt);
      },
    },
  });
}
