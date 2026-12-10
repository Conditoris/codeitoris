/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ConfirmRequest, LoadWarning, PendingAction } from "@conditoris/client/deploy";
import { TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Textarea } from "~/components/ui/textarea";

import { useAction } from "../useAction";
import { confirmBlocker, needsTypedEnvironment, toLocalInput } from "./deployModel";

const HOUR = 3_600_000;

function warningText(warning: LoadWarning): string {
  const above = warning.playersOnline > warning.playerThreshold;
  const parts = [
    above
      ? `${warning.playersOnline} players are online, above the threshold of ${warning.playerThreshold}.`
      : null,
    warning.inPeakHours
      ? `It's peak hours${warning.peakWindow == null ? "" : ` (${warning.peakWindow})`}.`
      : null,
  ].filter((part) => part !== null);
  return parts.join(" ");
}

/** A warning for production during peak hours or above the player threshold. Never a block. */
function LoadWarningRow({ warning }: { readonly warning: LoadWarning }) {
  return (
    <p className="flex items-start gap-2 text-sm">
      <TriangleAlertIcon
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-warning-foreground"
      />
      <span>
        {warningText(warning)} Players will notice the restart. You can still deploy now, or
        schedule it for a quieter time.
      </span>
    </p>
  );
}

const needsWarning = (warning: LoadWarning | null | undefined): warning is LoadWarning =>
  warning != null && (warning.inPeakHours || warning.playersOnline > warning.playerThreshold);

/**
 * The confirm step: the reasons a confirmer must write, the typed environment name, and
 * deploy now or schedule for later. Everything works from the keyboard; Enter submits.
 */
export function ConfirmForm({
  action,
  now,
  onDone,
  confirm,
  askSecond,
}: {
  readonly action: PendingAction;
  readonly now: number;
  readonly onDone: () => void;
  readonly confirm: (request: ConfirmRequest) => Promise<PendingAction>;
  readonly askSecond: () => Promise<PendingAction>;
}) {
  const ids = useId();
  const [typedEnvironment, setTyped] = useState("");
  const [smokeOverrideReason, setSmokeReason] = useState("");
  const [rollbackReason, setRollbackReason] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState(() => toLocalInput(now + 3 * HOUR));
  const { pending, run, errorFor } = useAction<"confirm" | "second">();
  const warning = needsWarning(action.loadWarning) ? action.loadWarning : null;
  const later = warning !== null && when === "later";
  const blocker = confirmBlocker(
    action,
    {
      typedEnvironment,
      smokeOverrideReason,
      rollbackReason,
      scheduleAt: later ? scheduleAt : null,
    },
    now,
  );
  const second = action.confirmations.length > 0;

  const submit = async () => {
    if (blocker !== null) return;
    const request: ConfirmRequest = {
      parameterHash: action.parameterHash,
      ...(needsTypedEnvironment(action) ? { typedEnvironment: typedEnvironment.trim() } : {}),
      ...(later ? { startAt: new Date(scheduleAt).toISOString() } : {}),
      ...(action.smokeFailed === true ? { smokeOverrideReason: smokeOverrideReason.trim() } : {}),
      ...(action.kind === "ROLLBACK" ? { rollbackReason: rollbackReason.trim() } : {}),
    };
    const next = await run("confirm", () => confirm(request));
    if (next !== null) onDone();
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
      {action.smokeFailed === true ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-smoke`}>Why override the failed smoke run?</Label>
          <Textarea
            id={`${ids}-smoke`}
            rows={2}
            value={smokeOverrideReason}
            onChange={(event) => setSmokeReason(event.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            Stored on the release and shown on every later screen for it.
          </p>
        </div>
      ) : null}
      {action.kind === "ROLLBACK" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-rollback`}>Why roll back?</Label>
          <Input
            id={`${ids}-rollback`}
            value={rollbackReason}
            onChange={(event) => setRollbackReason(event.target.value)}
          />
          <p className="text-muted-foreground text-xs">One line. It becomes the rollback's why.</p>
        </div>
      ) : null}
      {warning === null ? null : (
        <div className="flex flex-col gap-2.5">
          <LoadWarningRow warning={warning} />
          <RadioGroup
            aria-label="When"
            value={when}
            onValueChange={(value) => setWhen(value === "later" ? "later" : "now")}
          >
            <Label>
              <Radio value="now" /> Deploy now
            </Label>
            <Label>
              <Radio value="later" /> Schedule for later
            </Label>
          </RadioGroup>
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
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          disabled={pending !== null}
          aria-disabled={blocker !== null}
          aria-describedby={blocker === null ? undefined : `${ids}-blocker`}
        >
          {later ? "Schedule" : second ? "Give the second confirmation" : "Confirm"}
        </Button>
        {action.required < 2 && !second ? (
          <Button
            type="button"
            variant="link"
            size="sm"
            disabled={pending !== null}
            onClick={() => {
              void run("second", askSecond).then((next) => {
                if (next !== null) onDone();
              });
            }}
          >
            Ask for a second confirmer
          </Button>
        ) : null}
      </div>
      {blocker === null ? null : (
        <p id={`${ids}-blocker`} className="text-muted-foreground text-xs">
          {blocker}
        </p>
      )}
      {[errorFor("confirm"), errorFor("second")].map((message) =>
        message === null ? null : (
          <p key={message} role="alert" className="text-destructive-foreground text-sm">
            {message}
          </p>
        ),
      )}
    </form>
  );
}
