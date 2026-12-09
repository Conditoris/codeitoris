import type { AgentSessionView } from "@conditoris/client/board";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuTrigger } from "~/components/ui/menu";

import { sessionLabel, sessionStatusLabel } from "./boardModel";

/**
 * A button that acts with one of the viewer's own sessions, picked from a menu so they see which
 * chat it moves. With no session to act with, it says what to open first.
 */
export function SessionAction({
  label,
  candidates,
  whenNone,
  act,
  onOpen,
}: {
  readonly label: string;
  readonly candidates: ReadonlyArray<AgentSessionView>;
  readonly whenNone: string;
  readonly act: (sessionId: string) => Promise<void>;
  /** Called as the menu opens, to read the candidates again. */
  readonly onOpen?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (candidates.length === 0) {
    return <span className="text-xs text-muted-foreground">{whenNone}</span>;
  }

  const pick = (sessionId: string) => {
    setBusy(true);
    setError(null);
    act(sessionId).then(
      () => setBusy(false),
      (cause: unknown) => {
        setBusy(false);
        setError(cause instanceof Error ? cause.message : String(cause));
      },
    );
  };

  return (
    <span className="flex flex-col items-start gap-1">
      <Menu onOpenChange={(open) => (open ? onOpen?.() : undefined)}>
        <MenuTrigger render={<Button variant="outline" size="xs" disabled={busy} />}>
          {label}
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="start">
          {candidates.map((session) => (
            <MenuItem key={session.id} onClick={() => pick(session.id)}>
              <span className="max-w-64 truncate">{sessionLabel(session)}</span>
              <MenuItemDetail>{sessionStatusLabel(session.status)}</MenuItemDetail>
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
      {error === null ? null : (
        <span role="alert" className="text-xs text-destructive-foreground">
          {error}
        </span>
      )}
    </span>
  );
}
