/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { type DraftFile, DraftFile as DraftFileSchema } from "@conditoris/client/corrections";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";

import { messageOf, useBackendData } from "../useBackendData";
import { correctionsApi } from "./correctionsApi";

// One save per pause in typing rather than one per key.
const SAVE_AFTER_MS = 800;
const RETRY_AFTER_MS = 10_000;
// While a sent review waits for its machine, the page checks for delivery this often.
const DELIVERY_CHECK_MS = 5_000;

const NO_FILES: ReadonlyArray<DraftFile> = [];
const storageKey = (sessionId: string) => `codeitoris.correctionDraft.${sessionId}`;
const decodeStored = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(DraftFileSchema)),
);

/** Edits the backend has not confirmed, kept on this machine so a draft written offline survives. */
const unsaved = {
  read: (sessionId: string): ReadonlyArray<DraftFile> | null => {
    const stored = window.localStorage.getItem(storageKey(sessionId));
    if (stored === null) return null;
    const decoded = decodeStored(stored);
    return decoded._tag === "Some" ? decoded.value : null;
  },
  write: (sessionId: string, files: ReadonlyArray<DraftFile>) =>
    window.localStorage.setItem(storageKey(sessionId), JSON.stringify(files)),
  clear: (sessionId: string) => window.localStorage.removeItem(storageKey(sessionId)),
};

const loadDraft = (sessionId: string | null) =>
  sessionId === null ? Promise.resolve(null) : correctionsApi.draft(sessionId);

export type DraftSync =
  | { readonly kind: "saved" }
  | { readonly kind: "saving" }
  | { readonly kind: "unsaved"; readonly reason: string };

/**
 * A session's pending review. Edits show at once, save to the backend after a pause, and wait on
 * this machine while the backend is unreachable, so a draft written offline syncs when it returns.
 * The backend's copy wins only when this machine has no unsaved edits.
 */
export function useCorrectionDraft(sessionId: string | null) {
  const { state, reload } = useBackendData(sessionId, loadDraft);
  const [edited, setEdited] = useState<ReadonlyArray<DraftFile> | null>(() =>
    sessionId === null ? null : unsaved.read(sessionId),
  );
  const [sync, setSync] = useState<DraftSync>({ kind: "saved" });
  const [sending, setSending] = useState(false);
  const timer = useRef<number | null>(null);
  // Saves run one after another, so a slow earlier save can't overwrite a later one.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<ReadonlyArray<DraftFile> | null>(edited);

  const draft = state.kind === "loaded" ? state.data : null;
  const reloadDraft = useStableCallback(() => reload());
  const sent = draft?.state === "submitted" || draft?.state === "queued";
  const files = edited ?? draft?.files ?? NO_FILES;

  const persist = (id: string, next: ReadonlyArray<DraftFile>) => {
    queue.current = queue.current.then(async () => {
      if (latest.current !== next) return;
      setSync({ kind: "saving" });
      try {
        await (next.length === 0 ? correctionsApi.discard(id) : correctionsApi.save(id, next));
        if (latest.current === next) {
          unsaved.clear(id);
          setSync({ kind: "saved" });
        }
      } catch (cause) {
        setSync({ kind: "unsaved", reason: messageOf(cause) });
        if (latest.current === next) schedule(id, next, RETRY_AFTER_MS);
      }
    });
    return queue.current;
  };

  const schedule = (id: string, next: ReadonlyArray<DraftFile>, after: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void persist(id, next);
    }, after);
  };

  const flush = useStableCallback(() => {
    if (sessionId === null || timer.current === null || latest.current === null) return;
    window.clearTimeout(timer.current);
    timer.current = null;
    void persist(sessionId, latest.current);
  });

  const sendWaiting = useStableCallback(() => {
    if (sessionId !== null && latest.current !== null) schedule(sessionId, latest.current, 0);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a draft written offline on an earlier visit is sent once the page opens again.
  useEffect(() => {
    sendWaiting();
    return () => flush();
  }, [sendWaiting, flush]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls a sent review until its machine delivers it.
  useEffect(() => {
    if (!sent) return;
    const interval = window.setInterval(() => void reloadDraft(), DELIVERY_CHECK_MS);
    return () => window.clearInterval(interval);
  }, [sent, reloadDraft]);

  const update = (next: ReadonlyArray<DraftFile>) => {
    if (sessionId === null || sent) return;
    latest.current = next;
    setEdited(next);
    unsaved.write(sessionId, next);
    setSync({ kind: "saving" });
    schedule(sessionId, next, SAVE_AFTER_MS);
  };

  const saveAndSubmit = async (id: string): Promise<string | null> => {
    try {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      if (latest.current !== null) await persist(id, latest.current);
      if (latest.current !== null && unsaved.read(id) !== null) {
        return "Your draft isn't saved yet, so it can't be sent. Try again when the backend answers.";
      }
      await correctionsApi.submit(id);
      latest.current = null;
      setEdited(null);
      await reload();
      return null;
    } catch (cause) {
      return messageOf(cause);
    }
  };

  const submit = async (): Promise<string | null> => {
    if (sessionId === null) return "No session is open.";
    setSending(true);
    const problem = await saveAndSubmit(sessionId);
    setSending(false);
    return problem;
  };

  /** Takes a sent review back before its machine picks it up, to edit it again. */
  const withdraw = async (): Promise<string | null> => {
    if (sessionId === null || draft === null) return null;
    try {
      await correctionsApi.withdraw(sessionId);
      await reload();
      return null;
    } catch (cause) {
      return messageOf(cause);
    }
  };

  return {
    files,
    draft,
    // A session the backend has not heard of yet has nowhere to keep a draft.
    enabled: sessionId !== null,
    loading: state.kind === "loading",
    loadError: state.kind === "failed" ? state.message : null,
    sync,
    sent,
    sending,
    update,
    submit,
    withdraw,
    reload: reloadDraft,
  };
}
