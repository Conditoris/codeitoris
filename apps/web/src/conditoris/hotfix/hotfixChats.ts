import * as Schema from "effect/Schema";
import { create } from "zustand";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

const KEY = "codeitoris:hotfix-chats:v1";
const KEPT = 50;
const Stored = Schema.Record(Schema.String, Schema.String);

function readLinks(): Readonly<Record<string, string>> {
  try {
    return getLocalStorageItem(KEY, Stored) ?? {};
  } catch {
    return {};
  }
}

/** Which hotfix each chat works on, by scoped thread key. Kept in this browser only. */
export const useHotfixChats = create<{ readonly links: Readonly<Record<string, string>> }>()(
  () => ({ links: readLinks() }),
);

function save(links: Readonly<Record<string, string>>) {
  useHotfixChats.setState({ links });
  try {
    setLocalStorageItem(KEY, links, Stored);
  } catch {
    // Without storage the chats stay linked until the app reloads.
  }
}

export function linkHotfix(threadKey: string, hotfixId: string) {
  const { [threadKey]: _previous, ...others } = useHotfixChats.getState().links;
  save(Object.fromEntries([...Object.entries(others), [threadKey, hotfixId]].slice(-KEPT)));
}

/** A cancelled or rolled-back hotfix leaves its chats as normal ones, which can ask for another. */
export const unlinkHotfix = (hotfixId: string) =>
  save(
    Object.fromEntries(
      Object.entries(useHotfixChats.getState().links).filter(([, id]) => id !== hotfixId),
    ),
  );

/** The chat a hotfix is being fixed in, when it was started from this browser. */
export const chatOf = (links: Readonly<Record<string, string>>, hotfixId: string) =>
  Object.entries(links).findLast(([, id]) => id === hotfixId)?.[0] ?? null;

/** Resolves with the prompt to send once the person has chosen, or null when there is nothing to ask. */
type AskAboutHotfix = (prompt: string) => Promise<string> | null;

const openChats = new Map<string, AskAboutHotfix>();

/** Lets the composer of `threadKey` ask before it sends. Returns the way to stop. */
export function registerHotfixChat(threadKey: string, ask: AskAboutHotfix) {
  openChats.set(threadKey, ask);
  return () => {
    if (openChats.get(threadKey) === ask) openChats.delete(threadKey);
  };
}

/**
 * Called by the composer's send with what the person wrote. Null means send now, which is every
 * message but one that asks for a hotfix. Otherwise it holds `sendInFlight`, so a second send can't
 * start while the hotfix window is open.
 */
export function askBeforeSend(
  threadKey: string,
  prompt: string,
  sendInFlight: { current: boolean },
): Promise<string> | null {
  const asked = openChats.get(threadKey)?.(prompt) ?? null;
  if (asked === null) return null;
  sendInFlight.current = true;
  return asked.finally(() => {
    sendInFlight.current = false;
  });
}
