/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { DialogFooter, DialogPanel } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";

import { confirmBlocker, needsTypedEnvironment, viewerBlock } from "../deploy/deployModel";
import { useViewer } from "../deploy/pendingActionsStore";
import { StatusPill } from "../StatusPill";
import { useAction } from "../useAction";
import { hotfixApi } from "./hotfixApi";
import { Problem, Row, Rows } from "./HotfixParts";

/** Who approved, and how many more it waits for. */
function Approvers({ action }: { readonly action: PendingActionView }) {
  return (
    <Rows label="Approvals">
      {action.confirmations.map((confirmation) => (
        <Row key={confirmation.memberId} name={confirmation.memberName}>
          <StatusPill tone="success" glyph="done" label="Approved" />
        </Row>
      ))}
      {Array.from({ length: action.waitingFor }, (_, index) => (
        <Row key={index} name={`Someone else with deploy on ${action.network}`}>
          <StatusPill tone="neutral" glyph="not-started" label="Asked in their inbox" />
        </Row>
      ))}
    </Rows>
  );
}

/**
 * The approval of one pending action. It confirms with the hash of the action on screen. When the
 * backend replaces that action, what was typed no longer counts and the person has to look again.
 */
export function HotfixApproval({
  action,
  now,
  footer,
  onSettled,
  children,
}: {
  readonly action: PendingActionView;
  readonly now: number;
  /** Buttons before the approve button. */
  readonly footer: ReactNode;
  /** Called after the backend answered, whether it took the approval or refused it. */
  readonly onSettled: () => void;
  readonly children: ReactNode;
}) {
  const ids = useId();
  const viewer = useViewer();
  const approve = useAction<"approve">();
  const [firstSeen] = useState(action.parameterHash);
  const [typed, setTyped] = useState({ hash: action.parameterHash, text: "" });
  const text = typed.hash === action.parameterHash ? typed.text : "";
  const blockedBy = viewerBlock(action, viewer);
  const blocker = confirmBlocker(action, { typedEnvironment: text, scheduleAt: null }, now);

  const submit = () => {
    if (blocker !== null || approve.pending !== null) return;
    void approve
      .run("approve", () =>
        hotfixApi.confirm(action.id, {
          parameterHash: action.parameterHash,
          ...(needsTypedEnvironment(action) ? { typedEnvironment: text.trim() } : {}),
        }),
      )
      .then(onSettled);
  };

  return (
    <form
      aria-label="Approve"
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <DialogPanel>
        {children}
        <p className="text-sm">{action.summary}</p>
        {action.warnings.map((warning) => (
          <p key={warning} className="flex items-start gap-2 text-sm">
            <TriangleAlertIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning-foreground"
            />
            {warning}
          </p>
        ))}
        {action.required < 2 ? null : <Approvers action={action} />}
        {action.parameterHash === firstSeen ? null : (
          <p role="status" className="text-sm text-warning-foreground">
            This changed while you had it open. Read it again before you approve it.
          </p>
        )}
        {blockedBy !== null ? (
          action.youConfirmed ? null : (
            <p className="text-muted-foreground text-sm">{blockedBy}</p>
          )
        ) : needsTypedEnvironment(action) ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${ids}-env`}>Type {action.environment} to approve</Label>
            <Input
              id={`${ids}-env`}
              autoComplete="off"
              spellCheck={false}
              value={text}
              onChange={(event) =>
                setTyped({ hash: action.parameterHash, text: event.target.value })
              }
            />
          </div>
        ) : null}
        <Problem>{approve.errorFor("approve")}</Problem>
      </DialogPanel>
      <DialogFooter>
        {footer}
        {blockedBy !== null ? null : (
          <Button type="submit" disabled={blocker !== null || approve.pending !== null}>
            {approve.pending === null ? null : <Spinner />}
            Approve
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
