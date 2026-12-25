import { type ParsedLocation, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { isElectron } from "~/env";
import { getLocalStorageItem, useLocalStorage } from "~/hooks/useLocalStorage";

import { IDE_PATH } from "./ideThread";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set by a deliberate move to the chat view, so the thread route does not send it on. */
    codeitorisChatView?: true;
  }
}

/** Where a session opens: the IDE page or upstream's chat view. */
type SessionView = "ide" | "chat";

// The key predates the setting covering every opened session, not just the start page.
const SESSION_VIEW_KEY = "codeitoris.startPage";
const SessionViewSchema = Schema.Literals(["ide", "chat"]);

export function useSessionView() {
  return useLocalStorage<SessionView, SessionView>(SESSION_VIEW_KEY, "ide", SessionViewSchema);
}

const readSessionView = (): SessionView =>
  getLocalStorageItem(SESSION_VIEW_KEY, SessionViewSchema) ?? "ide";

/** History state for a navigation that should show a thread in the chat view. */
export const CHAT_VIEW_STATE = { codeitorisChatView: true } as const;

/** The path the window shows, read from the hash in the desktop app. */
export function openedOn(location: Pick<Location, "pathname" | "hash">, electron: boolean) {
  if (!electron) return location.pathname;
  const path = location.hash.replace(/^#/, "").split("?")[0] ?? "";
  return path === "" ? "/" : path;
}

const startPath = typeof window === "undefined" ? "/" : openedOn(window.location, isElectron);
let decided = false;

/** Whether this run should move from where it opened to the IDE page. Runs once per app run. */
export function shouldStartOnIde(start: string, setting: SessionView, current: string) {
  return setting === "ide" && start === "/" && (current === "/" || current.startsWith("/draft/"));
}

let previousPathname: string | null = null;

/**
 * Sends an app that opened on its start page to the IDE page, once per run, unless the person
 * chose the chat view. A draft upstream opened for the start page in the meantime stays a draft.
 * Also remembers the last page shown, which `openThreadInIde` reads.
 */
export function useSessionViewRouting() {
  const navigate = useNavigate();
  const router = useRouter();
  const [setting] = useSessionView();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records each shown page for the thread route's redirect, which runs outside React.
  useEffect(() => {
    previousPathname = router.state.resolvedLocation?.pathname ?? null;
    return router.subscribe("onResolved", (event) => {
      previousPathname = event.toLocation.pathname;
    });
  }, [router]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaves the start page for the IDE page once per app run.
  useEffect(() => {
    if (decided) return;
    decided = true;
    const current = router.state.location.pathname;
    if (!followsWindow(current)) return;
    if (shouldStartOnIde(startPath, setting, current)) {
      void navigate({ to: IDE_PATH, replace: true });
    }
  }, [navigate, router, setting]);
}

export interface ThreadRouteEntry {
  readonly view: SessionView;
  readonly preload: boolean;
  readonly pathname: string;
  readonly keepsChat: boolean;
  readonly previousPathname: string | null;
  /** The thread is the draft the person was on, just sent. */
  readonly sentDraft: boolean;
  /** False for a router on memory history, as in browser tests. */
  readonly followsWindow: boolean;
  readonly narrow: boolean;
}

/**
 * Whether a thread the chat view is about to show opens on the IDE page instead. It stays in the
 * chat view when the person chose that view, asked for it, is on a phone-sized screen, sent a
 * draft that just became this thread, or only changed the chat view's search or panels.
 */
export function opensInIde(entry: ThreadRouteEntry): boolean {
  return (
    entry.view === "ide" &&
    !entry.preload &&
    !entry.keepsChat &&
    entry.followsWindow &&
    !entry.narrow &&
    !entry.sentDraft &&
    entry.previousPathname !== entry.pathname
  );
}

const isNarrow = () => window.matchMedia("(max-width: 767px)").matches;

// A router on memory history, as in browser tests, doesn't follow the window's address.
const followsWindow = (pathname: string) => openedOn(window.location, isElectron) === pathname;

/** Whether a file clicked in a chat shown at `pathname` opens on the IDE page. */
export const chatFilesOpenInIde = (pathname: string) =>
  readSessionView() === "ide" && !isNarrow() && followsWindow(pathname);

function isSentDraft(previous: string | null, environmentId: string, threadId: string) {
  const draftId = previous?.match(/^\/draft\/([^/]+)$/)?.[1];
  if (draftId === undefined) return false;
  const drafts = useComposerDraftStore.getState();
  const id = DraftId.make(decodeURIComponent(draftId));
  const sent = drafts.getDraftSession(id)?.promotedTo ?? drafts.getPromotedDraftRedirect(id);
  return sent?.environmentId === environmentId && sent.threadId === threadId;
}

/** The chat thread route's `beforeLoad`: opens the thread on the IDE page when it should. */
export function openThreadInIde({
  location,
  params,
  preload,
}: {
  readonly location: ParsedLocation;
  readonly params: { readonly environmentId: string; readonly threadId: string };
  readonly preload: boolean;
}) {
  const entry: ThreadRouteEntry = {
    view: readSessionView(),
    preload,
    pathname: location.pathname,
    keepsChat: location.state.codeitorisChatView === true,
    previousPathname,
    sentDraft: isSentDraft(previousPathname, params.environmentId, params.threadId),
    followsWindow: followsWindow(location.pathname),
    narrow: isNarrow(),
  };
  if (!opensInIde(entry)) return;
  throw redirect({
    to: IDE_PATH,
    search: { env: params.environmentId, thread: params.threadId },
    replace: true,
  });
}
