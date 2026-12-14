/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ChangelogView, PendingActionView } from "@conditoris/client/deploy";
import type { MoveView } from "@conditoris/client/pipeline";
import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { LoadingRows } from "../../ConditorisPageShell";
import { useNow } from "../../board/useNow";
import { CopyChangelogButton } from "../../deploy/CopyChangelogButton";
import { deployApi } from "../../deploy/deployApi";
import { PendingActionRow } from "../../deploy/PendingActionRow";
import { loadChangelog } from "../../deploy/releaseContent";
import { type BackendData, messageOf, useBackendData } from "../../useBackendData";
import {
  changelogLines,
  ROLLBACK_REASON_MIN,
  rollbackSlots,
  slotLabel,
  textKeys,
} from "./moveModel";
import { Heading, Refusal } from "./MoveParts";

/** The players' changelog of a finished production move, all of it, ready to copy. */
export function MoveChangelog({
  state,
  title = "Changelog",
  copyIsMain,
}: {
  readonly state: BackendData<ChangelogView | null>;
  readonly title?: string;
  readonly copyIsMain: boolean;
}) {
  if (state.kind === "loading") return <LoadingRows />;
  if (state.kind === "failed") {
    return (
      <p className="text-muted-foreground text-sm">Couldn't read the changelog: {state.message}</p>
    );
  }
  const changelog = state.data;
  if (changelog === null) {
    return (
      <p className="text-muted-foreground text-sm">
        No changelog yet. The agent drafts one after the release.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <Heading>{title}</Heading>
        {copyIsMain ? null : <CopyChangelogButton text={changelog.copyText} />}
      </div>
      <div aria-label="Changelog" className="flex flex-col gap-1 text-sm">
        {textKeys(changelogLines(changelog.copyText), (line) => line.text).map(
          ({ key, item: line }) => (
            <p key={key} className={line.heading ? "pt-1 font-medium" : "text-muted-foreground"}>
              {line.text}
            </p>
          ),
        )}
      </div>
    </div>
  );
}

/** The changelog of one of several finished moves, which loads its own. */
export function OwnChangelog({
  release,
  title,
}: {
  readonly release: string;
  readonly title: string;
}) {
  const { state } = useBackendData(release, loadChangelog);
  return <MoveChangelog state={state} title={title} copyIsMain={false} />;
}

const loadSlots = (network: string) => deployApi.releaseState(network);

/**
 * Takes the release's servers back to what they ran before. Each slot becomes a pending rollback
 * that someone confirms like any other action.
 */
export function RollbackPanel({
  move,
  onCancel,
}: {
  readonly move: MoveView;
  readonly onCancel: () => void;
}) {
  const ids = useId();
  const now = useNow();
  const { state } = useBackendData(move.network, loadSlots);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [proposed, setProposed] = useState<ReadonlyArray<PendingActionView>>([]);
  const slots = state.kind === "loaded" ? rollbackSlots(state.data, move.release ?? "") : [];
  const ready = slots.length > 0 && reason.trim().length >= ROLLBACK_REASON_MIN && !sending;

  const propose = async () => {
    if (!ready) return;
    setSending(true);
    setRefusal(null);
    const made: Array<PendingActionView> = [];
    try {
      for (const slot of slots) {
        made.push(
          await deployApi.proposeRollback({
            network: move.network,
            slot: slot.slot,
            reason: reason.trim(),
          }),
        );
      }
    } catch (error: unknown) {
      setRefusal(messageOf(error));
    }
    setProposed(made);
    setSending(false);
  };

  if (proposed.length > 0) {
    return (
      <div className="flex flex-col gap-2">
        <Heading>Rollback asked for</Heading>
        <p className="text-muted-foreground text-sm">Nothing goes back until it is confirmed.</p>
        <ul className="flex flex-col">
          {proposed.map((action) => (
            <li key={action.id}>
              <PendingActionRow action={action} now={now} />
            </li>
          ))}
        </ul>
        <Refusal text={refusal} />
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void propose();
      }}
    >
      <Heading>Roll back</Heading>
      {state.kind === "loading" ? (
        <LoadingRows />
      ) : state.kind === "failed" ? (
        <p className="text-destructive-foreground text-sm">
          Couldn't read what the servers run: {state.message}
        </p>
      ) : slots.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No server runs this release with an older one to go back to.
        </p>
      ) : (
        <ul aria-label="Goes back" className="flex flex-col gap-1 text-sm">
          {slots.map((slot) => (
            <li key={slot.slot} className="flex justify-between gap-3">
              <span>{slotLabel(slot.slot)}</span>
              <span className="text-muted-foreground">back to {slot.previous}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-reason`}>Why</Label>
        <Textarea
          id={`${ids}-reason`}
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.currentTarget.value)}
        />
      </div>
      <Refusal text={refusal} />
      <div className="flex gap-2">
        <Button type="submit" variant="destructive-outline" disabled={!ready}>
          {sending ? <Spinner /> : null}
          Ask to roll back
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
