import { type RefObject, useEffect } from "react";

import {
  composerTargetKey,
  type ComposerThreadTarget,
  useComposerDraftStore,
} from "~/composerDraftStore";

import { asksForHotfix, pastedHotfixLines } from "./hotfixWords";

const EDITABLE = "input, textarea, [contenteditable='true']";
const COMPOSER = "[data-chat-composer-stack]";

interface DraftMemory {
  /** Pasted lines the draft still holds, which are not the person's own words. */
  readonly pasted: ReadonlyArray<string>;
  /** What the person chose to send as a normal message, so sending it again doesn't ask again. */
  readonly declined: string | null;
}

// Outside React, because a failed send can remount the chat around the draft it puts back.
const memories = new Map<string, DraftMemory>();
const EMPTY: DraftMemory = { pasted: [], declined: null };

const memoryOf = (key: string) => memories.get(key) ?? EMPTY;

const promptOf = (target: ComposerThreadTarget) =>
  useComposerDraftStore.getState().getComposerDraft(target)?.prompt ?? "";

/** Whether sending `prompt` from this draft should open the hotfix window. */
export function draftAsks(target: ComposerThreadTarget, prompt: string): boolean {
  const { pasted, declined } = memoryOf(composerTargetKey(target));
  return prompt !== declined && asksForHotfix(prompt, pasted);
}

export function declineHotfix(target: ComposerThreadTarget, prompt: string) {
  const key = composerTargetKey(target);
  memories.set(key, { ...memoryOf(key), declined: prompt });
}

function rememberPaste(key: string, lines: ReadonlyArray<string>) {
  if (lines.length === 0) return;
  const memory = memoryOf(key);
  memories.set(key, { ...memory, pasted: [...memory.pasted, ...lines] });
}

function forgetGone(key: string, prompt: string) {
  const memory = memories.get(key);
  // A send empties the draft and a failed one puts it back, so an empty draft forgets nothing.
  if (memory === undefined || prompt === "") return;
  const pasted = memory.pasted.filter((line) => prompt.includes(line));
  const declined = memory.declined === prompt ? prompt : null;
  if (pasted.length === 0 && declined === null) memories.delete(key);
  else memories.set(key, { pasted, declined });
}

/** Follows what is pasted into the composer that `root` sits in. */
export function useHotfixDraftMemory(
  target: ComposerThreadTarget,
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for pastes, which reach the draft as plain text with nothing to tell them from typing.
  useEffect(() => {
    const document = root.current?.ownerDocument;
    if (!enabled || document === undefined) return;
    const key = composerTargetKey(target);
    const onPaste = (event: ClipboardEvent) => {
      const element = event.target as Element | null;
      const stack = element?.closest?.(COMPOSER) ?? null;
      // A paste outside every field goes to the composer too.
      const reachesComposer =
        stack === null
          ? element?.closest?.(EDITABLE) == null
          : stack === root.current?.closest(COMPOSER);
      if (!reachesComposer) return;
      rememberPaste(key, pastedHotfixLines(event.clipboardData?.getData("text/plain") ?? ""));
    };
    // Captured, so the lines are known before the composer writes them into the draft.
    document.addEventListener("paste", onPaste, true);
    const unsubscribe = useComposerDraftStore.subscribe(() => forgetGone(key, promptOf(target)));
    return () => {
      document.removeEventListener("paste", onPaste, true);
      unsubscribe();
    };
  }, [target, root, enabled]);
}
