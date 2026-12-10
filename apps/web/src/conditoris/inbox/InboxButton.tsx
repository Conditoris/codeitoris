/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useNavigate } from "@tanstack/react-router";
import { InboxIcon } from "lucide-react";
import { useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";

import { useBoardStore } from "../board/boardStore";
import { QuestionRow } from "../board/QuestionRow";
import { useNow } from "../board/useNow";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { needsYou } from "../deploy/deployModel";
import { InboxActions } from "../deploy/InboxActions";
import { usePendingActionsPolling, usePendingActionsStore } from "../deploy/pendingActionsStore";
import { extensionsDue } from "../devservers/devServerModel";
import { ExtensionRow } from "../devservers/ExtensionRow";
import { useMyLeasesPolling, useMyLeasesStore } from "../devservers/myLeasesStore";
import { inboxOrder, inboxState, waitingLine } from "./inboxModel";

/**
 * The inbox in every page header: what waits on the person, answerable without leaving the page.
 * With something waiting, the trigger says what, so it works as the page's banner too.
 */
export function InboxButton() {
  const navigate = useNavigate();
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const board = useBoardStore((state) => state.board);
  const loadError = useBoardStore((state) => state.loadError);
  const feed = useBoardStore((state) => state.feed);
  const reachable = useCodeitorisStatusStore(
    (state) => state.status?.reachability?.reachable !== false,
  );
  const mine = useMyLeasesStore((state) => state.mine);
  const actions = usePendingActionsStore((state) => state.actions);
  const now = useNow();
  const [open, setOpen] = useState(false);
  useMyLeasesPolling(signedIn);
  usePendingActionsPolling(signedIn);
  if (!signedIn) return null;
  const inbox = inboxState({ waiting: board?.waiting ?? null, loadError, feed, reachable });
  const waiting = inbox.kind === "loaded" ? inbox.waiting : [];
  const extensions = extensionsDue(mine);
  const toConfirm = needsYou(actions ?? [], now);
  const line = waitingLine(waiting, extensions.length, toConfirm.length);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-label={line === null ? "Inbox, nothing waiting" : `Inbox: ${line}`}
          />
        }
      >
        <InboxIcon aria-hidden />
        {line === null ? (
          <span className="max-md:sr-only">Inbox</span>
        ) : (
          <>
            <span className="max-lg:hidden">{line}</span>
            <Badge variant="warning" className="lg:hidden">
              {waiting.length + extensions.length + toConfirm.length}
            </Badge>
          </>
        )}
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-[min(28rem,calc(100vw-2rem))]">
        <PopoverTitle>Waiting on you</PopoverTitle>
        <InboxActions
          waiting={toConfirm}
          reachable={reachable}
          now={now}
          onOpen={() => setOpen(false)}
        />
        {extensions.length === 0 ? null : (
          <ul aria-label="Lease extensions" className="mt-2 flex flex-col border-b">
            {extensions.map((lease) => (
              <li key={lease.id} className="border-t py-3 first:border-t-0">
                <ExtensionRow lease={lease} />
              </li>
            ))}
          </ul>
        )}
        {inbox.kind === "loading" ? (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            Loading what waits on you.
          </p>
        ) : inbox.kind === "unreachable" ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {inbox.reason} Questions and handoffs show here once it's back.
          </p>
        ) : waiting.length === 0 ? (
          extensions.length === 0 && toConfirm.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {inbox.staleBecause ??
                "Nothing right now. Agents' questions, handoffs, lease extensions and actions to confirm land here."}
            </p>
          ) : null
        ) : (
          <>
            {inbox.staleBecause === null ? null : (
              <p className="mt-2 text-xs text-muted-foreground">{inbox.staleBecause}</p>
            )}
            <ul className="mt-2 flex max-h-96 flex-col overflow-y-auto">
              {inboxOrder(waiting).map((item) => (
                <li key={`${item.kind}:${item.id}`} className="border-t py-3 first:border-t-0">
                  {item.kind === "question" ? (
                    <QuestionRow item={item} now={now} />
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-sm">
                          {item.from}'s agent offers a handoff: {item.text}
                        </span>
                        <span className="text-xs text-muted-foreground">{item.taskTitle}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setOpen(false);
                          void navigate({ to: "/board", search: { task: item.taskId } });
                        }}
                      >
                        Open task
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </PopoverPopup>
    </Popover>
  );
}
