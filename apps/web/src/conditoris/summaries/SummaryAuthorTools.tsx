/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PinKind, SummaryView } from "@conditoris/client/summaries";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { requestConfirmDialog } from "~/confirmDialog";

import { useAction } from "../useAction";
import { summariesApi } from "./summariesApi";
import { dateInputValue, expiryFromDateInput, pinTargetProblem } from "./summaryModel";

const DAY = 24 * 60 * 60 * 1000;

function ErrorLine({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-xs">
      {message}
    </p>
  );
}

function PinForm({ id, onDone }: { readonly id: string; readonly onDone: () => void }) {
  const [kind, setKind] = useState<PinKind>("pr");
  const [target, setTarget] = useState("");
  const [pinned, setPinned] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const action = useAction<"pin">();
  const problem = pinTargetProblem(kind, target);

  const pin = () => {
    if (action.pending !== null) return;
    setTouched(true);
    if (problem !== null) return;
    const value = target.trim();
    void action
      .run("pin", () => summariesApi.pin(id, kind, value))
      .then((result) => {
        if (result === null) return;
        setPinned(value);
        setTarget("");
        setTouched(false);
      });
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        pin();
      }}
    >
      <p className="text-muted-foreground text-xs">
        Posts a comment there with the link and the topic, and nothing else from the summary.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          aria-label="Pin to"
          value={[kind]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "pr" || value === "ticket") setKind(value);
          }}
        >
          <ToggleGroupItem value="pr">Pull request</ToggleGroupItem>
          <ToggleGroupItem value="ticket">Ticket</ToggleGroupItem>
        </ToggleGroup>
        <Input
          aria-label={kind === "pr" ? "Pull request, as owner/repo#12" : "Ticket key"}
          placeholder={kind === "pr" ? "owner/repo#12" : "ABC-12"}
          className="w-48"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={action.pending !== null}>
          {action.pending === "pin" ? <Spinner /> : null}
          Pin
        </Button>
        <Button type="button" size="sm" variant="ghost-muted" onClick={onDone}>
          Close
        </Button>
      </div>
      <ErrorLine message={touched ? problem : null} />
      <ErrorLine message={action.errorFor("pin")} />
      {pinned === null ? null : (
        <p role="status" className="text-muted-foreground text-xs">
          Pinned to {pinned}.
        </p>
      )}
    </form>
  );
}

function ExpiryForm({
  view,
  onChanged,
  onDone,
}: {
  readonly view: SummaryView;
  readonly onChanged: () => void;
  readonly onDone: () => void;
}) {
  const [tomorrow] = useState(() => dateInputValue(Date.now() + DAY));
  const [value, setValue] = useState(() =>
    dateInputValue(view.expiresAt == null ? Date.now() + 14 * DAY : Date.parse(view.expiresAt)),
  );
  const action = useAction<"save" | "clear">();
  const expiresAt = expiryFromDateInput(value);

  const save = (next: string | null, name: "save" | "clear") => {
    if (action.pending !== null) return;
    void action
      .run(name, () => summariesApi.setExpiry(view.id, next))
      .then((result) => {
        if (result === null) return;
        onChanged();
        onDone();
      });
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (expiresAt !== null) save(expiresAt, "save");
      }}
    >
      <p className="text-muted-foreground text-xs">
        The summary and its link are removed at the end of this day.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="Remove the summary after"
          className="w-44"
          min={tomorrow}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={expiresAt === null || action.pending !== null}
        >
          {action.pending === "save" ? <Spinner /> : null}
          Save
        </Button>
        {view.expiresAt == null ? null : (
          <Button
            type="button"
            size="sm"
            variant="ghost-muted"
            disabled={action.pending !== null}
            onClick={() => save(null, "clear")}
          >
            {action.pending === "clear" ? <Spinner /> : null}
            Keep until I delete it
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost-muted" onClick={onDone}>
          Close
        </Button>
      </div>
      <ErrorLine message={action.errorFor("save") ?? action.errorFor("clear")} />
    </form>
  );
}

type Open = "pin" | "expiry" | null;

/** What only the summary's author can do: pin it, give it an expiry, or delete it. */
export function SummaryAuthorTools({
  view,
  onChanged,
  onDeleted,
}: {
  readonly view: SummaryView;
  readonly onChanged: () => void;
  readonly onDeleted: () => void;
}) {
  const [open, setOpen] = useState<Open>(null);
  const action = useAction<"delete">();
  // The confirm dialog is open before the delete starts, so pending alone can't stop a second one.
  const confirming = useRef(false);

  const remove = async () => {
    if (action.pending !== null || confirming.current) return;
    confirming.current = true;
    const confirmed =
      (await requestConfirmDialog(
        `Delete "${view.topic}"? Its link stops working for everyone you sent it to.`,
      )) ?? false;
    confirming.current = false;
    if (!confirmed) return;
    const result = await action.run("delete", () => summariesApi.delete(view.id));
    if (result !== null) onDeleted();
  };

  const toggle = (next: Exclude<Open, null>) =>
    setOpen((current) => (current === next ? null : next));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={open === "pin"}
          onClick={() => toggle("pin")}
        >
          Pin to a ticket or pull request
        </Button>
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={open === "expiry"}
          onClick={() => toggle("expiry")}
        >
          {view.expiresAt == null ? "Set an expiry" : "Change the expiry"}
        </Button>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={action.pending !== null}
          onClick={() => void remove()}
        >
          {action.pending === "delete" ? <Spinner /> : null}
          Delete
        </Button>
      </div>
      {open === "pin" ? <PinForm id={view.id} onDone={() => setOpen(null)} /> : null}
      {open === "expiry" ? (
        <ExpiryForm view={view} onChanged={onChanged} onDone={() => setOpen(null)} />
      ) : null}
      <ErrorLine message={action.errorFor("delete")} />
    </div>
  );
}
