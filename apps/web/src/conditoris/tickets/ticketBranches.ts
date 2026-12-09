import type { DraftId } from "~/composerDraftStore";

const branches = new Map<DraftId, string>();

/** Names the branch a ticket's draft opens its worktree on, instead of a generated one. */
export function setTicketBranch(draftId: DraftId, branch: string) {
  branches.set(draftId, branch);
}

/**
 * The composer's send spreads this into its new-worktree request. A draft that no ticket started
 * gets nothing, so upstream generates the branch as before.
 */
export function ticketWorktreeBranch(draftId: DraftId | null): { readonly branch?: string } {
  const branch = draftId === null ? undefined : branches.get(draftId);
  return branch === undefined ? {} : { branch };
}
