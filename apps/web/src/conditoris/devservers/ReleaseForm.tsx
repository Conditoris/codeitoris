/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { useAction } from "../useAction";
import { ANSWER_FIELDS, formAnswers } from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { FormAnswers, LeaseView, ReleaseView } from "./devServerSchemas";

const HINTS: Record<keyof FormAnswers, string> = {
  database: "Tables, rows or balances you added or changed",
  world: "Builds, regions, entities or world files",
  permissions: "Ranks, groups or nodes you granted",
  other: "Anything else the next person should know",
};

const EMPTY = { database: "", world: "", permissions: "", other: "" };

/**
 * The four answers that end a lease, the same an agent gives to lease_release. Four boxes prompt
 * for the four places state hides.
 */
export function ReleaseForm({
  lease,
  onReleased,
  onCancel,
}: {
  readonly lease: LeaseView;
  readonly onReleased: (release: ReleaseView) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Record<keyof FormAnswers, string>>(EMPTY);
  const action = useAction<"release">();
  const release = () =>
    void action
      .run("release", () => devServersApi.release(lease.id, formAnswers(draft)))
      .then((released) => {
        if (released !== null) onReleased(released);
      });

  return (
    <form
      aria-label={`Release ${lease.server}`}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        release();
      }}
    >
      <p className="text-muted-foreground text-sm">
        What did this lease change? Leave a box empty only if nothing changed there.
      </p>
      {ANSWER_FIELDS.map(({ key, label }) => (
        <label key={key} className="flex flex-col gap-1">
          <span className="font-medium text-sm">{label}</span>
          <Textarea
            size="sm"
            rows={2}
            placeholder={HINTS[key]}
            value={draft[key]}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
          />
        </label>
      ))}
      {action.errorFor("release") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {action.errorFor("release")}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={action.pending !== null}>
          {action.pending === "release" ? <Spinner /> : null}
          Release {lease.server}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
