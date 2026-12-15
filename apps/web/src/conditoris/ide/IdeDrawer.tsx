/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { useEffect, useEffectEvent } from "react";

import ChatView from "~/components/ChatView";
import { PersistentThreadTerminalDrawer } from "~/components/PersistentThreadTerminals";
import { useThreadTerminalActions } from "~/components/terminal/useThreadTerminalActions";
import { Button } from "~/components/ui/button";
import { ComposerHandleContext } from "~/composerHandleContext";
import { cn } from "~/lib/utils";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useTerminalUiStateStore } from "~/terminalUiStateStore";

import { TestPilotTab } from "../testpilot/TestPilotTab";
import type { DrawerTab } from "./ideLayout";
import { CHAT_VIEW_STATE } from "./sessionView";

const TABS: ReadonlyArray<{ readonly id: DrawerTab; readonly label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "terminal", label: "Terminal" },
  { id: "testpilot", label: "TestPilot" },
];

/**
 * The session's chat as upstream renders a side chat in its panel: embedded, with the session's
 * own thread as host, so its shell commands run in this drawer's terminal. `data-side-chat-pane`
 * is what upstream's composer checks to know a focused composer belongs to an embedded chat.
 */
function DrawerChat({
  threadRef,
  runShellCommand,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly runShellCommand: (command: string) => void;
}) {
  const navigate = useNavigate();
  return (
    <div data-side-chat-pane={threadRef.threadId} className="flex h-full min-h-0 flex-col">
      <ComposerHandleContext value={null}>
        <ChatView
          environmentId={threadRef.environmentId}
          threadId={threadRef.threadId}
          routeKind="server"
          embedded={{
            hostRef: threadRef,
            // Diffs need the chat view's panel, which this page leaves out.
            openToolDiff: () =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: { environmentId: threadRef.environmentId, threadId: threadRef.threadId },
                state: CHAT_VIEW_STATE,
              }),
            runShellCommand,
          }}
        />
      </ComposerHandleContext>
    </div>
  );
}

function DrawerTerminal({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const setTerminalOpen = useTerminalUiStateStore((state) => state.setTerminalOpen);
  const markOpen = useEffectEvent((_threadKey: string) => setTerminalOpen(threadRef, true));
  const threadKey = `${threadRef.environmentId}:${threadRef.threadId}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- upstream's terminal drawer shows only while the thread's terminal is marked open in its store.
  useEffect(() => markOpen(threadKey), [threadKey]);
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <PersistentThreadTerminalDrawer
        threadRef={threadRef}
        threadId={threadRef.threadId}
        active
        composerHeight={0}
        launchContext={null}
        splitShortcutLabel={undefined}
        splitVerticalShortcutLabel={undefined}
        newShortcutLabel={undefined}
        closeShortcutLabel={undefined}
        keybindings={keybindings}
        onAddTerminalContext={() => undefined}
      />
    </div>
  );
}

/** Chat, terminal and the TestPilot live view for the open session, under the file viewer. */
export function IdeDrawer({
  threadRef,
  tab,
  open,
  onTab,
  onToggle,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly tab: DrawerTab;
  readonly open: boolean;
  readonly onTab: (tab: DrawerTab) => void;
  readonly onToggle: () => void;
}) {
  const terminalActions = useThreadTerminalActions(threadRef);
  const newTerminal = useTerminalUiStateStore((state) => state.newTerminal);

  const runShellCommand = (command: string) => {
    onTab("terminal");
    const launched = terminalActions.launchTerminal({
      place: (terminalId) => newTerminal(threadRef, terminalId),
    });
    if (launched === null) return;
    void launched.result.then(() =>
      terminalActions.writeToTerminal(launched.terminalId, `${command}\r`),
    );
  };

  return (
    <section
      aria-label="Session drawer"
      data-ide-region="drawer"
      className="flex h-full min-h-0 flex-col border-t"
    >
      <div className="flex h-9 shrink-0 items-center gap-1 px-2">
        <div role="tablist" aria-label="Drawer" className="flex items-center gap-1">
          {TABS.map(({ id, label }) => (
            <Button
              key={id}
              role="tab"
              aria-selected={open && tab === id}
              size="xs"
              variant={open && tab === id ? "secondary" : "ghost"}
              onClick={() => {
                onTab(id);
                if (!open) onToggle();
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={open ? "Collapse the drawer" : "Raise the drawer"}
          onClick={onToggle}
        >
          {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
        </Button>
      </div>
      <div className={cn("min-h-0 flex-1", !open && "hidden")}>
        {tab === "chat" ? (
          <DrawerChat threadRef={threadRef} runShellCommand={runShellCommand} />
        ) : tab === "terminal" ? (
          <DrawerTerminal threadRef={threadRef} />
        ) : open ? (
          // Mounted only while the drawer is up, so a hidden tab never keeps the game capturing.
          <TestPilotTab />
        ) : null}
      </div>
    </section>
  );
}
