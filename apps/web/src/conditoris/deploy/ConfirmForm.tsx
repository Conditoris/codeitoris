/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ConfirmRequest, PendingActionView } from "@conditoris/client/deploy";
import { TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Radio, RadioGroup } from "~/components/ui/radio-group";

import { messageOf } from "../useBackendData";
import { canSchedule, confirmBlocker, needsTypedEnvironment, toLocalInput } from "./deployModel";

const HOUR = 3_600_000;

/** The backend's peak hour and player warnings. Never a block. */
export function Warnings({ warnings }: { readonly warnings: ReadonlyArray<string> }) {
  return (
    <ul aria-label="Warnings" className="flex flex-col gap-1.5 text-sm">
      {warnings.map((warning) => (
        <li key={warning} className="flex items-start gap-2">
          <TriangleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-warning-foreground"
          />
          <span>{warning}</span>
        </li>
      ))}
    </ul>
  );
}

export interface ConfirmCalls {
  readonly confirm: (id: string, request: ConfirmRequest) => Promise<PendingActionView>;
  /** Sets the start time, which gives the action a new parameter hash. */
  readonly schedule: (id: string, startAt: string) => Promise<PendingActionView>;
}

/**
 * The confirm step: the typed environment name, start now or at a later time, and the ask for a
 * second confirmer. Everything works from the keyboard; Enter submits.
 */
export function ConfirmForm({
  action,
  now,
  calls,
  onSettled,
}: {
  readonly action: PendingActionView;
  readonly now: number;
  readonly calls: ConfirmCalls;
  /** Called with the backend's refusal, or null once it took the confirmation. */
  readonly onSettled: (refusal: string | null) => void;
}) {
  const ids = useId();
  const [typedEnvironment, setTyped] = useState("");
  const [askForSecond, setAskForSecond] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState(() => toLocalInput(now + 3 * HOUR));
  const [pending, setPending] = useState(false);
  const schedulable = canSchedule(action);
  const later = schedulable && when === "later";
  const blocker = confirmBlocker(
    action,
    { typedEnvironment, scheduleAt: later ? scheduleAt : null },
    now,
  );
  const second = action.confirmations.length > 0;

  const send = async (): Promise<string | null> => {
    try {
      const target = later
        ? await calls.schedule(action.id, new Date(scheduleAt).toISOString())
        : action;
      await calls.confirm(target.id, {
        parameterHash: target.parameterHash,
        ...(needsTypedEnvironment(action) ? { typedEnvironment: typedEnvironment.trim() } : {}),
        ...(askForSecond ? { askForSecond: true } : {}),
      });
      return null;
    } catch (error: unknown) {
      return messageOf(error);
    }
  };

  const submit = async () => {
    if (blocker !== null || pending) return;
    setPending(true);
    const failure = await send();
    onSettled(failure);
    setPending(false);
  };

  return (
    <form
      aria-label="Confirm"
      className="flex flex-col gap-4 border-t pt-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {action.warnings.length === 0 ? null : (
        <div className="flex flex-col gap-2.5">
          <Warnings warnings={action.warnings} />
          {schedulable ? (
            <>
              <p className="text-sm">
                Players will notice the restart. You can still start it now, or schedule it for a
                quieter time.
              </p>
              <RadioGroup
                aria-label="When"
                value={when}
                onValueChange={(value) => setWhen(value === "later" ? "later" : "now")}
              >
                <Label>
                  <Radio value="now" /> Start now
                </Label>
                <Label>
                  <Radio value="later" /> Schedule for later
                </Label>
              </RadioGroup>
            </>
          ) : null}
          {later ? (
            <div className="flex flex-col gap-1.5 ps-6">
              <Label htmlFor={`${ids}-at`}>Start at</Label>
              <Input
                id={`${ids}-at`}
                type="datetime-local"
                className="max-w-60"
                value={scheduleAt}
                onChange={(event) => setScheduleAt(event.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                At that time it waits for someone with deploy to say they're watching, then checks
                everything again before it starts.
              </p>
            </div>
          ) : null}
        </div>
      )}
      {needsTypedEnvironment(action) ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-env`}>
            Type <span className="font-semibold">{action.environment}</span> to confirm
          </Label>
          <Input
            id={`${ids}-env`}
            className="max-w-60"
            autoComplete="off"
            spellCheck={false}
            value={typedEnvironment}
            onChange={(event) => setTyped(event.target.value)}
          />
        </div>
      ) : null}
      {action.required < 2 ? (
        <Label>
          <Checkbox
            checked={askForSecond}
            onCheckedChange={(checked) => setAskForSecond(checked === true)}
          />
          Ask for a second confirmer too
        </Label>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={pending}
          aria-disabled={blocker !== null}
          aria-describedby={blocker === null ? undefined : `${ids}-blocker`}
        >
          {later ? "Schedule" : second ? "Give the second confirmation" : "Confirm"}
        </Button>
      </div>
      {blocker === null ? null : (
        <p id={`${ids}-blocker`} className="text-muted-foreground text-xs">
          {blocker}
        </p>
      )}
    </form>
  );
}
