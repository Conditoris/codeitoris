import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

import { messageOf, useBackendData } from "../useBackendData";
import { type PullKey, reviewApi } from "./reviewApi";
import {
  EMPTY_REVIEW,
  fromSavedDraft,
  isEmptyReview,
  parsePullRef,
  pullRefLabel,
  toDraftRequest,
  type WrittenReview,
} from "./reviewModel";

// One save per pause in typing rather than one per key.
const SAVE_AFTER_MS = 800;
const RETRY_AFTER_MS = 10_000;

const loadDraft = (ref: string) => {
  const key = parsePullRef(ref);
  return key === null
    ? Promise.reject(new Error(`${ref} is not a pull request.`))
    : reviewApi.draft(key);
};

function persist(key: PullKey, review: WrittenReview): Promise<void> {
  return isEmptyReview(review)
    ? reviewApi.discardDraft(key)
    : reviewApi.saveDraft(key, toDraftRequest(review)).then(() => undefined);
}

/**
 * The member's unsubmitted review of one pull request, saved to the backend as they write so a
 * reload or another device picks it up. Submitting deletes it on the backend; `clear` matches that.
 *
 * @param canSave false for a member who can't review here: their edits stay on this page only
 */
export function useReviewDraft(pullKey: PullKey, canSave: boolean) {
  const { state } = useBackendData(pullRefLabel(pullKey), loadDraft);
  const saved = state.kind === "loaded" ? fromSavedDraft(state.data) : null;
  const [edited, setEdited] = useState<WrittenReview | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const pending = useRef<{ readonly timer: number; readonly review: WrittenReview } | null>(null);
  // Saves run one after another, so a slow earlier save can't overwrite a later one.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const left = useRef(false);

  // A failed load leaves the saved draft unknown, and saving then would overwrite it.
  const saving = canSave && state.kind === "loaded";

  const schedule = (review: WrittenReview, after: number) => {
    if (pending.current !== null) window.clearTimeout(pending.current.timer);
    pending.current = { timer: window.setTimeout(flush, after), review };
  };

  const send = (review: WrittenReview) => {
    queue.current = queue.current.then(() =>
      persist(pullKey, review).then(
        () => setSaveError(null),
        (cause: unknown) => {
          setSaveError(messageOf(cause));
          // A newer edit already waiting will carry this one with it.
          if (pending.current === null && !left.current) schedule(review, RETRY_AFTER_MS);
        },
      ),
    );
  };

  const flush = () => {
    const waiting = pending.current;
    if (waiting === null) return;
    window.clearTimeout(waiting.timer);
    pending.current = null;
    send(waiting.review);
  };

  const flushOnLeave = useStableCallback(flush);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaving the page sends the edit still waiting out its pause.
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      flushOnLeave();
    };
  }, [flushOnLeave]);

  const update = (next: WrittenReview) => {
    setEdited(next);
    if (saving) schedule(next, SAVE_AFTER_MS);
  };

  const review = edited ?? saved ?? EMPTY_REVIEW;
  return {
    review,
    ready: state.kind !== "loading",
    problem:
      state.kind === "failed"
        ? `Your saved draft didn't load, so changes here aren't saved: ${state.message}`
        : saveError === null
          ? null
          : `Your draft isn't saved: ${saveError}`,
    /** Sends the review as it stands again, after a save failed. */
    retrySave:
      saving && saveError !== null
        ? () => {
            if (pending.current !== null) window.clearTimeout(pending.current.timer);
            pending.current = null;
            send(review);
          }
        : null,
    update,
    clear: () => {
      if (pending.current !== null) window.clearTimeout(pending.current.timer);
      pending.current = null;
      setEdited(EMPTY_REVIEW);
      // A save still in flight when the review went out would bring the draft back.
      if (saving) send(EMPTY_REVIEW);
    },
  };
}
