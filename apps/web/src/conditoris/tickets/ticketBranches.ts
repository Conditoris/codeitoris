import * as Schema from "effect/Schema";

import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

// Kept beside the composer's drafts in local storage, so a reload before sending keeps the name.
const KEY = "codeitoris:ticket-branches:v1";
const Stored = Schema.Record(Schema.String, Schema.String);

function readAll(): Record<string, string> {
  try {
    return getLocalStorageItem(KEY, Stored) ?? {};
  } catch {
    return {};
  }
}

const isOpenDraft = (draftId: string) => {
  const draft = useComposerDraftStore.getState().getDraftSession(draftId as DraftId);
  return draft !== null && draft.promotedTo == null;
};

/** Names the branch a ticket's draft opens its worktree on, instead of a generated one. */
export function setTicketBranch(draftId: DraftId, branch: string) {
  const kept = Object.entries(readAll()).filter(([id]) => id !== draftId && isOpenDraft(id));
  try {
    setLocalStorageItem(KEY, { ...Object.fromEntries(kept), [draftId]: branch }, Stored);
  } catch {
    // Without storage the draft's worktree gets upstream's generated branch name.
  }
}

/**
 * The composer's send spreads this into its new-worktree request. A draft that no ticket started
 * gets nothing, so upstream generates the branch as before.
 */
export function ticketWorktreeBranch(draftId: DraftId | null): { readonly branch?: string } {
  const branch = draftId === null ? undefined : readAll()[draftId];
  return branch === undefined ? {} : { branch };
}
