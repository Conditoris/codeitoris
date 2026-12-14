import { useEffect } from "react";
import { create } from "zustand";

import type { DraftId } from "~/composerDraftStore";

const useWaiting = create<{ readonly ids: ReadonlySet<DraftId> }>(() => ({ ids: new Set() }));

/** Takes the draft off the list, and answers whether it was on it, so it sends only once. */
function take(draftId: DraftId): boolean {
  const { ids } = useWaiting.getState();
  if (!ids.has(draftId)) return false;
  const rest = new Set(ids);
  rest.delete(draftId);
  useWaiting.setState({ ids: rest });
  return true;
}

/** Sends the draft's text as soon as its chat shows and can send, once. */
export function sendWhenOpened(draftId: DraftId) {
  useWaiting.setState(({ ids }) => ({ ids: new Set(ids).add(draftId) }));
}

/**
 * The chat's side of `sendWhenOpened`. `ready` is true while the shown draft could send now, and
 * `send` sends what its composer holds.
 */
export function useSendWhenOpened(draftId: DraftId | null, ready: boolean, send: () => unknown) {
  const waiting = useWaiting((state) => draftId !== null && state.ids.has(draftId));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a draft opened to be sent sends once its chat can.
  useEffect(() => {
    if (waiting && ready && draftId !== null && take(draftId)) void send();
  }, [draftId, ready, send, waiting]);
}
