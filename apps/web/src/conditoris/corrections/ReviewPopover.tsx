/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { DraftFile } from "@conditoris/client/corrections";
import type { WorktreeView } from "@conditoris/client/worktree";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "~/components/ui/popover";
import { Radio, RadioGroup } from "~/components/ui/radio-group";

import { reviewApi } from "../review/reviewApi";
import { parsePullRef } from "../review/reviewModel";
import { StatusPill } from "../StatusPill";
import { messageOf, useBackendData } from "../useBackendData";
import { countCorrections, gitHubReview } from "./draftModel";
import type { Corrections } from "./useCorrections";

type Destination = "agent" | "github" | "both";

// Past this many, drift from the agent's own edits leaves more of a review unplaced.
const SEND_SOON_AFTER = 5;

const rangeText = (startLine: number, endLine: number) =>
  startLine === endLine ? `Line ${startLine}` : `Lines ${startLine} to ${endLine}`;

const fileName = (path: string) => path.split("/").at(-1) ?? path;

const loadPull = (ref: string | null) => {
  const key = ref === null ? null : parsePullRef(ref);
  return key === null ? Promise.resolve(null) : reviewApi.pull(key).then((view) => view.pull);
};

/** The path of `file` inside the pull request's repository, or null when it is in another. */
function repoPathIn(worktree: WorktreeView | null, repository: string) {
  return (file: DraftFile) => {
    if (file.repo !== repository) return null;
    const repo = worktree?.repos.find((entry) => entry.gitHubName === repository);
    const prefix = repo === undefined || repo.path === "" ? "" : `${repo.path}/`;
    return file.path.startsWith(prefix) ? file.path.slice(prefix.length) : file.path;
  };
}

function CorrectionRow({
  path,
  correction,
  corrections,
  canPlace,
  onOpen,
  onPlace,
}: {
  readonly path: string;
  readonly correction: DraftFile["corrections"][number];
  readonly corrections: Corrections;
  readonly canPlace: boolean;
  readonly onOpen: (path: string, line: number) => void;
  readonly onPlace: (path: string, id: string) => void;
}) {
  const file = corrections.placedFile(path);
  const placed = file?.corrections.find((entry) => entry.id === correction.id);
  const missing = file !== undefined && !file.available;
  const unplaced = placed?.status === "unplaced";
  const line = placed !== undefined && !unplaced ? placed.startLine : correction.startLine;
  return (
    <li className="flex flex-col gap-1 py-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="min-w-0 truncate rounded-sm text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          disabled={missing}
          onClick={() => onOpen(path, line)}
        >
          {fileName(path)},{" "}
          {rangeText(
            placed?.startLine ?? correction.startLine,
            placed?.endLine ?? correction.endLine,
          ).toLowerCase()}
        </button>
        {missing ? (
          <StatusPill tone="neutral" glyph="ended" label="Code not available on this machine" />
        ) : unplaced ? (
          <StatusPill tone="neutral" glyph="ended" label="Not placed" />
        ) : placed?.status === "moved" ? (
          <StatusPill tone="warning" glyph="attention" label="Moved" />
        ) : null}
      </div>
      <p className="line-clamp-2 text-xs text-muted-foreground">
        {correction.kind === "delete" ? "Delete. " : ""}
        {correction.note.trim() === "" ? "Code only" : correction.note}
      </p>
      {unplaced && !missing ? (
        <div className="flex gap-3 text-xs">
          <span className="text-muted-foreground">
            The code changed here. It was at{" "}
            {rangeText(correction.startLine, correction.endLine).toLowerCase()}.
          </span>
          <Button
            size="xs"
            variant="link"
            disabled={!canPlace}
            title={canPlace ? undefined : `Open ${fileName(path)} and select the lines first`}
            onClick={() => onPlace(path, correction.id)}
          >
            Place on selection
          </Button>
          <Button size="xs" variant="link" onClick={() => corrections.remove(path, correction.id)}>
            Drop
          </Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * "Send review" and the pending list behind it: every correction with where it sits now, and the
 * destinations. When the session's work is in a pull request, the review can also go to GitHub as
 * the member's own review comments.
 */
export function ReviewPopover({
  corrections,
  worktree,
  pull,
  canPlace,
  onOpen,
  onPlace,
}: {
  readonly corrections: Corrections;
  readonly worktree: WorktreeView | null;
  /** The session's open pull request, as `owner/name` and number. */
  readonly pull: { readonly repository: string; readonly number: number } | null;
  readonly canPlace: (path: string) => boolean;
  readonly onOpen: (path: string, line: number) => void;
  readonly onPlace: (path: string, id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState<Destination>("agent");
  const [problem, setProblem] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const count = countCorrections(corrections.files);
  const [owner = "", name = ""] = pull?.repository.split("/") ?? [];
  const pullKey = pull === null ? null : { owner, name, number: pull.number };
  const toGitHub = pull !== null && destination !== "agent";
  const { state: pullState } = useBackendData(
    toGitHub && open && pull !== null ? `${pull.repository}#${pull.number}` : null,
    loadPull,
  );
  const head = pullState.kind === "loaded" ? (pullState.data?.headSha ?? null) : null;
  const plan =
    pull === null || head === null
      ? null
      : gitHubReview(corrections.files, head, repoPathIn(worktree, pull.repository));
  const draft = corrections.draft;
  const machine = draft?.machine ?? "its machine";

  const send = async () => {
    if (count === 0) return;
    setProblem(null);
    setDelivered(false);
    if (toGitHub) {
      if (pullKey === null || plan === null) {
        setProblem("The pull request's head hasn't loaded yet. Try again in a moment.");
        return;
      }
      setPosting(true);
      const refusal = await reviewApi.submit(pullKey, plan.submission).then(
        () => null,
        (cause: unknown) => messageOf(cause),
      );
      setPosting(false);
      if (refusal !== null) {
        setProblem(`GitHub didn't take the review: ${refusal}`);
        return;
      }
      if (destination === "github") {
        corrections.update([]);
        setDelivered(true);
        setOpen(false);
        return;
      }
    }
    const failed = await corrections.submit();
    if (failed !== null) {
      setProblem(failed);
      return;
    }
    // The trigger now reads "Review sent", and opens again for its state.
    setOpen(false);
  };

  const status =
    draft?.state === "queued" ? (
      <StatusPill
        tone="warning"
        glyph="not-started"
        label={`Queued, delivers when ${machine} is online`}
      />
    ) : draft?.state === "submitted" ? (
      <StatusPill tone="info" glyph="in-progress" label={`Delivering to ${machine}`} />
    ) : delivered ? (
      <StatusPill tone="success" glyph="done" label="Sent" />
    ) : null;

  // Nothing written and nothing on its way: no review to send or follow.
  if (count === 0 && !corrections.sent && !delivered) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button size="xs" variant={corrections.sent || count === 0 ? "outline" : "default"}>
            {corrections.sent || count === 0 ? "Review sent" : `Send review (${count})`}
          </Button>
        }
      />
      <PopoverPopup align="end" className="w-[min(30rem,calc(100vw-2rem))]">
        <PopoverTitle>Pending review</PopoverTitle>
        <p className="mt-1 text-xs text-muted-foreground">
          {corrections.sync.kind === "unsaved"
            ? `Saved on this machine only, the backend didn't answer: ${corrections.sync.reason}`
            : "Only you can see this draft, on any machine you sign in on."}
        </p>
        {status === null ? null : <div className="mt-2">{status}</div>}
        {count > SEND_SOON_AFTER && !corrections.sent ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Send soon: the agent's own edits move more of a long review out of place.
          </p>
        ) : null}
        {corrections.placements.kind === "failed" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            This machine couldn't check where the corrections sit: {corrections.placements.message}
          </p>
        ) : null}
        <ul className="mt-2 max-h-72 divide-y overflow-y-auto">
          {corrections.files.flatMap((file) =>
            file.corrections.map((correction) => (
              <CorrectionRow
                key={correction.id}
                path={file.path}
                correction={correction}
                corrections={corrections}
                canPlace={!corrections.sent && canPlace(file.path)}
                onOpen={(path, line) => {
                  setOpen(false);
                  onOpen(path, line);
                }}
                onPlace={onPlace}
              />
            )),
          )}
        </ul>
        {corrections.sent ? (
          <div className="mt-3 flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void corrections.withdraw().then((failed) => setProblem(failed))}
            >
              Take it back to edit
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {pull === null ? null : (
              <RadioGroup
                aria-label="Send to"
                value={destination}
                onValueChange={(value) => setDestination(value as Destination)}
              >
                {(
                  [
                    ["agent", "The agent"],
                    ["github", "GitHub"],
                    ["both", "Both"],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2">
                    <Radio value={value} />
                    {label}
                  </label>
                ))}
              </RadioGroup>
            )}
            {toGitHub && pullState.kind === "failed" ? (
              <p className="text-xs text-muted-foreground">
                The pull request didn't load: {pullState.message}
              </p>
            ) : null}
            {toGitHub && plan !== null && plan.inBody.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {plan.inBody.length === 1
                  ? "1 correction goes"
                  : `${plan.inBody.length} corrections go`}{" "}
                into the review body, not on its lines: {plan.inBody[0]!.reason}.
              </p>
            ) : null}
            {problem === null ? null : (
              <p role="alert" className="text-xs text-destructive-foreground">
                {problem}
              </p>
            )}
            <div className="flex justify-end">
              <Button
                size="sm"
                disabled={count === 0 || corrections.sending || posting}
                onClick={() => void send()}
              >
                {corrections.sending || posting ? "Sending" : "Send review"}
              </Button>
            </div>
          </div>
        )}
      </PopoverPopup>
    </Popover>
  );
}
