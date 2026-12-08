/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CommandLine, ProposalView } from "@conditoris/client/memory";
import { type FormEvent, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

import { describeAge } from "../connectionPresentation";
import { holds, type MemberAccess, skillProject, skillScopeLabel } from "../memberAccess";
import { useAction } from "../useAction";
import {
  canRewrite,
  COMMAND_KIND_LABEL,
  diffCounts,
  diffLines,
  proposalHeading,
  proposerLabel,
  tallyLabel,
} from "./skillPresentation";
import { skillsApi } from "./skillsApi";

type ProposalAction = "up" | "down" | "withdraw-vote" | "comment" | "withdraw";

function ErrorLine({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-sm">
      {message}
    </p>
  );
}

function CommandPanel({ commands }: { readonly commands: ReadonlyArray<CommandLine> }) {
  return (
    <section aria-labelledby="commands" className="flex flex-col gap-2">
      <h3 id="commands" className="font-semibold text-sm">
        What it tells Claude to run or open
      </h3>
      {commands.length === 0 ? (
        <p className="text-muted-foreground text-sm">No commands or links.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {commands.map((command) => (
            <li
              key={`${command.line}:${command.text}`}
              className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2"
            >
              <span className="w-8 shrink-0 text-right font-mono text-muted-foreground text-xs">
                {command.line}
              </span>
              <code className="min-w-0 flex-1 break-all font-mono text-xs">{command.text}</code>
              <span className="flex flex-wrap gap-1">
                {command.added ? <Badge variant="info">New in this proposal</Badge> : null}
                {command.kinds.map((kind) => (
                  <Badge key={kind} variant={kind === "pipe_to_shell" ? "error" : "outline"}>
                    {COMMAND_KIND_LABEL[kind] ?? kind}
                  </Badge>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LINE_CLASS = {
  add: "bg-success/10 text-success-foreground",
  remove: "bg-destructive/10 text-destructive-foreground",
  same: "text-foreground/80",
} as const;

function Diff({ diff }: { readonly diff: string }) {
  const lines = diffLines(diff);
  const counts = diffCounts(lines);
  return (
    <section aria-labelledby="diff" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="diff" className="font-semibold text-sm">
          What changes
        </h3>
        <span className="text-muted-foreground text-xs">
          {counts.added} {counts.added === 1 ? "line" : "lines"} added, {counts.removed} removed
        </span>
      </div>
      {lines.length === 0 ? (
        <p className="text-muted-foreground text-sm">The text is the same as the version in use.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <div className="flex min-w-max flex-col py-2 font-mono text-xs leading-relaxed">
            {lines.map((line) =>
              line.kind === "hunk" ? (
                line === lines[0] ? null : (
                  <div key={line.text} aria-hidden="true" className="px-3 text-muted-foreground">
                    ⋯
                  </div>
                )
              ) : (
                <div
                  key={`${line.oldLine}:${line.newLine}`}
                  className={cn("flex", LINE_CLASS[line.kind])}
                >
                  <span className="w-10 shrink-0 select-none pr-3 text-right text-muted-foreground">
                    {line.newLine ?? line.oldLine}
                  </span>
                  <span aria-hidden="true" className="w-4 shrink-0 select-none">
                    {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
                  </span>
                  <span className="sr-only">
                    {line.kind === "add" ? "Added: " : line.kind === "remove" ? "Removed: " : ""}
                  </span>
                  <span className="whitespace-pre pr-4">{line.text}</span>
                </div>
              ),
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function VoteControls({
  proposal,
  action,
  onVoted,
}: {
  readonly proposal: ProposalView;
  readonly action: ReturnType<typeof useAction<ProposalAction>>;
  readonly onVoted: (proposal: ProposalView) => void;
}) {
  const [downReason, setDownReason] = useState<string | null>(null);
  const id = proposal.summary.id;
  const revision = proposal.summary.revision;
  const settle = (result: ProposalView | null) => {
    if (result === null) return;
    setDownReason(null);
    onVoted(result);
  };
  const voteDown = (event: FormEvent) => {
    event.preventDefault();
    const comment = downReason?.trim() ?? "";
    void action
      .run("down", () =>
        skillsApi.vote(id, { up: false, revision, ...(comment === "" ? {} : { comment }) }),
      )
      .then(settle);
  };
  const mine = proposal.myVote;

  return (
    <div className="flex flex-col gap-2">
      {mine == null ? null : (
        <p className="text-sm">
          You voted {mine.up ? "up" : "down"} on this revision
          {mine.comment == null ? "." : `: "${mine.comment}"`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {mine?.up === true ? null : (
          <Button
            size="sm"
            variant="outline"
            disabled={action.pending !== null}
            onClick={() =>
              void action.run("up", () => skillsApi.vote(id, { up: true, revision })).then(settle)
            }
          >
            {action.pending === "up" ? <Spinner /> : null}
            Up-vote
          </Button>
        )}
        {downReason === null && mine?.up !== false ? (
          <Button size="sm" variant="ghost-muted" onClick={() => setDownReason("")}>
            Down-vote
          </Button>
        ) : null}
        {mine == null ? null : (
          <Button
            size="sm"
            variant="ghost-muted"
            disabled={action.pending !== null}
            onClick={() =>
              void action.run("withdraw-vote", () => skillsApi.withdrawVote(id)).then(settle)
            }
          >
            {action.pending === "withdraw-vote" ? <Spinner /> : null}
            Withdraw your vote
          </Button>
        )}
      </div>
      {downReason === null ? null : (
        <form className="flex flex-col gap-1.5" onSubmit={voteDown}>
          <label htmlFor="down-reason" className="text-sm">
            Why? A reason holds the proposal back until you withdraw it or a revision fixes it.
          </label>
          <div className="flex flex-wrap gap-1.5">
            <Input
              id="down-reason"
              className="min-w-64 flex-1"
              placeholder="Optional"
              value={downReason}
              onChange={(event) => setDownReason(event.target.value)}
            />
            <Button type="submit" size="sm" variant="outline" disabled={action.pending !== null}>
              {action.pending === "down" ? <Spinner /> : null}
              Down-vote
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDownReason(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      <ErrorLine
        message={
          action.errorFor("up") ?? action.errorFor("down") ?? action.errorFor("withdraw-vote")
        }
      />
    </div>
  );
}

function Votes({ proposal }: { readonly proposal: ProposalView }) {
  if (proposal.votes.length === 0) return null;
  return (
    <section aria-labelledby="votes" className="flex flex-col gap-2">
      <h3 id="votes" className="font-semibold text-sm">
        Votes
      </h3>
      <ul className="flex flex-col gap-1.5 text-sm">
        {proposal.votes.map((vote) => (
          <li key={`${vote.memberId}:${vote.revision}`} className="flex flex-col">
            <span className={cn(!vote.counts && "text-muted-foreground")}>
              {vote.memberName} voted {vote.up ? "up" : "down"} on revision {vote.revision}
              {vote.withdrawn ? ", then withdrew it" : ""}
              {vote.blocking ? " · holding it back" : ""}
              {!vote.counts && !vote.withdrawn ? " · does not count" : ""}
            </span>
            {vote.comment == null ? null : (
              <span className="text-muted-foreground">"{vote.comment}"</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Discussion({
  proposal,
  action,
  onPosted,
}: {
  readonly proposal: ProposalView;
  readonly action: ReturnType<typeof useAction<ProposalAction>>;
  readonly onPosted: (proposal: ProposalView) => void;
}) {
  const [text, setText] = useState("");
  const [now] = useState(() => Date.now());
  const post = async (event: FormEvent) => {
    event.preventDefault();
    const posted = await action.run("comment", () =>
      skillsApi.comment(proposal.summary.id, text.trim()),
    );
    if (posted === null) return;
    setText("");
    onPosted(posted);
  };
  return (
    <section aria-labelledby="discussion" className="flex flex-col gap-2">
      <h3 id="discussion" className="font-semibold text-sm">
        Discussion
      </h3>
      {proposal.discussion.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nobody has said anything yet.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {proposal.discussion.map((comment) => (
            <li key={`${comment.memberName}:${comment.at}`} className="flex flex-col">
              <span className="text-muted-foreground text-xs">
                {comment.memberName} · revision {comment.revision} · {describeAge(comment.at, now)}
              </span>
              <span className="whitespace-pre-wrap">{comment.text}</span>
            </li>
          ))}
        </ul>
      )}
      <form className="flex flex-col gap-1.5" onSubmit={(event) => void post(event)}>
        <label htmlFor="comment-text" className="sr-only">
          Add to the discussion
        </label>
        <Textarea
          id="comment-text"
          rows={2}
          placeholder="Add to the discussion"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <ErrorLine message={action.errorFor("comment")} />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={action.pending === "comment" || text.trim() === ""}
        >
          {action.pending === "comment" ? <Spinner /> : null}
          Comment
        </Button>
      </form>
    </section>
  );
}

/** One proposal: its tally, diff, command panel, votes and discussion. */
export function ProposalPanel({
  proposal,
  access,
  memberName,
  onChanged,
  onRevise,
}: {
  readonly proposal: ProposalView;
  readonly access: MemberAccess;
  readonly memberName: string | null;
  readonly onChanged: (proposal: ProposalView) => void;
  readonly onRevise: () => void;
}) {
  const action = useAction<ProposalAction>();
  const summary = proposal.summary;
  const open = summary.state === "open";
  const canDevelop = holds(access, "develop", skillProject(access, summary.scope));
  const rewritable = canRewrite(summary, memberName, canDevelop);
  const tally = summary.tally;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-xs">
          {proposalHeading(summary)} · {skillScopeLabel(summary.scope)} · proposed by{" "}
          {proposerLabel(summary)} · revision {summary.revision}
        </span>
        <h2 className="font-semibold text-xl">{summary.name}</h2>
        <p className="text-foreground/90 text-sm">{summary.description}</p>
        {proposal.rationale === "" ? null : (
          <p className="text-muted-foreground text-sm">Why: {proposal.rationale}</p>
        )}
      </div>

      {open ? (
        <section aria-labelledby="tally" className="flex flex-col gap-2.5 border-y py-4">
          <h3 id="tally" className="flex items-center gap-2 font-semibold text-base">
            {tally?.passes === true ? "Passing" : "Waiting for votes"}
            {tally == null ? null : (
              <Badge variant={tally.passes ? "success" : "warning"}>{tallyLabel(tally)}</Badge>
            )}
          </h3>
          {tally == null || tally.waitingOn.length === 0 ? null : (
            <ul className="list-disc pl-5 text-muted-foreground text-sm">
              {tally.waitingOn.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          {canDevelop ? (
            <VoteControls proposal={proposal} action={action} onVoted={onChanged} />
          ) : (
            <p className="text-muted-foreground text-sm">
              Voting needs develop access where this skill applies.
            </p>
          )}
        </section>
      ) : (
        <p className="text-sm">
          <Badge variant={summary.state === "accepted" ? "success" : "secondary"}>
            {summary.state}
          </Badge>{" "}
          {(summary.outcomeReasons ?? []).join(" ")}
        </p>
      )}

      {summary.kind === "retire" ? null : <CommandPanel commands={proposal.commands} />}
      {summary.kind === "retire" ? null : <Diff diff={proposal.diff} />}
      <Votes proposal={proposal} />
      <Discussion proposal={proposal} action={action} onPosted={onChanged} />

      {rewritable ? (
        <div className="flex flex-wrap gap-4 border-t pt-4 text-sm">
          <Button size="sm" variant="link" onClick={onRevise}>
            Revise the text
          </Button>
          <Button
            size="sm"
            variant="ghost-destructive"
            disabled={action.pending === "withdraw"}
            onClick={() =>
              void action
                .run("withdraw", () => skillsApi.withdraw(summary.id))
                .then((result) => result !== null && onChanged(result))
            }
          >
            Withdraw the proposal
          </Button>
          <ErrorLine message={action.errorFor("withdraw")} />
        </div>
      ) : null}
    </div>
  );
}
