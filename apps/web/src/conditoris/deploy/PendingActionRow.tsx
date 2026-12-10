import type { PendingAction } from "@conditoris/client/deploy";
import { Link } from "@tanstack/react-router";

import { StatusPill } from "../StatusPill";
import { actionPill, isExpired, KIND_LABEL, timeLeft } from "./deployModel";

/** One pending action as a row that opens its confirm screen. */
export function PendingActionRow({
  action,
  now,
  onOpen,
}: {
  readonly action: PendingAction;
  readonly now: number;
  readonly onOpen?: () => void;
}) {
  const live =
    !isExpired(action, now) && (action.state === "OPEN" || action.state === "WAITING_SECOND");
  return (
    <Link
      to="/deploy/actions/$actionId"
      params={{ actionId: action.id }}
      onClick={onOpen}
      className="-mx-2 flex items-start justify-between gap-3 rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="flex min-w-0 flex-col">
        <span className="break-words text-sm">{action.title}</span>
        <span className="text-muted-foreground text-xs">
          {KIND_LABEL[action.kind]} · {action.network} · {action.environment}
          {live ? ` · ${timeLeft(action.expiresAt, now)}` : ""}
        </span>
      </span>
      <StatusPill {...actionPill(action, now)} />
    </Link>
  );
}
