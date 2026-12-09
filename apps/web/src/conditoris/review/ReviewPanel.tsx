/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { XIcon } from "lucide-react";
import { useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Radio, RadioGroup } from "~/components/ui/radio-group";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";

import { LoadingRows } from "../ConditorisPageShell";
import { useAction } from "../useAction";
import type { ReviewEvent, ReviewPreview, ReviewSubmission } from "./githubSchemas";
import {
  type DraftComment,
  EVENT_LABEL,
  eventLabelOf,
  lineRangeLabel,
  outdatedBlocker,
  submissionBlocker,
  toSubmission,
  type WrittenReview,
} from "./reviewModel";

const EVENTS: ReadonlyArray<{ readonly value: ReviewEvent; readonly hint: string }> = [
  { value: "comment", hint: "Feedback without a verdict" },
  { value: "approve", hint: "Counts toward required reviews" },
  { value: "request_changes", hint: "Blocks the merge until you approve" },
];

function PreviewView({ preview }: { readonly preview: ReviewPreview }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        <span className="font-medium">{eventLabelOf(preview.event)}</span>
        <span className="text-muted-foreground">
          {preview.postsAs == null ? "" : ` as @${preview.postsAs}`} on commit{" "}
          <span className="font-mono">{preview.commitId.slice(0, 7)}</span>
        </span>
      </p>
      {preview.body === "" ? null : (
        <ChatMarkdown
          text={preview.body}
          cwd={undefined}
          isStreaming={false}
          parseRawHtml={false}
          untrustedLinks
        />
      )}
      {preview.comments.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {preview.comments.map((comment, index) => (
            <li
              // Two comments may share a path and line; the order is what GitHub gets.
              // oxlint-disable-next-line react/no-array-index-key
              key={index}
              className="flex flex-col gap-1 border-t pt-2"
            >
              <span className="truncate font-mono text-muted-foreground text-xs">
                {comment.path},{" "}
                {lineRangeLabel({ line: comment.line, startLine: comment.startLine ?? null })}
                {comment.side === "LEFT" ? " (old side)" : ""}
              </span>
              <ChatMarkdown
                text={comment.body}
                cwd={undefined}
                isStreaming={false}
                parseRawHtml={false}
                untrustedLinks
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The member's review of the pull request: their unsent line comments, a summary and a verdict.
 * It shows exactly what will be posted before it is posted. `blocked` says why it can't be sent.
 */
export function ReviewPanel({
  commitId,
  review,
  ready,
  saveProblem,
  onRetrySave,
  blocked,
  onChange,
  onJump,
  onRemoveDraft,
  preview,
  submit,
  onSubmitted,
}: {
  readonly commitId: string;
  readonly review: WrittenReview;
  /** False until the saved draft has loaded. */
  readonly ready: boolean;
  readonly saveProblem: string | null;
  readonly onRetrySave: (() => void) | null;
  readonly blocked: string | null;
  readonly onChange: (review: WrittenReview) => void;
  readonly onJump: (draft: DraftComment) => void;
  readonly onRemoveDraft: (id: string) => void;
  readonly preview: (submission: ReviewSubmission) => Promise<ReviewPreview>;
  readonly submit: (submission: ReviewSubmission) => Promise<unknown>;
  readonly onSubmitted: () => void;
}) {
  const { event, body, drafts } = review;
  const [shown, setShown] = useState<ReviewPreview | null>(null);
  const action = useAction<"preview" | "submit">();
  const blocker =
    blocked ?? outdatedBlocker(drafts, commitId) ?? submissionBlocker(event, body, drafts);
  const submission = toSubmission(event, commitId, body, drafts);
  const error = action.errorFor("preview") ?? action.errorFor("submit");

  if (shown !== null) {
    const refused = shown.refusal ?? (shown.postsAs == null ? "Authorise GitHub first." : null);
    return (
      <section aria-labelledby="review-preview" className="flex flex-col gap-3">
        <h3 id="review-preview" className="font-semibold text-sm">
          What goes to GitHub
        </h3>
        <PreviewView preview={shown} />
        {refused === null ? null : (
          <Alert variant="warning">
            <AlertTitle>GitHub won't take this review</AlertTitle>
            <AlertDescription>{refused}</AlertDescription>
          </Alert>
        )}
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            disabled={refused !== null || action.pending !== null}
            onClick={() =>
              void action
                .run("submit", () => submit(submission))
                .then((done) => {
                  if (done === null) return;
                  setShown(null);
                  onSubmitted();
                })
            }
          >
            {action.pending === "submit" ? <Spinner /> : null}
            Submit review
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setShown(null)}>
            Back to editing
          </Button>
        </div>
        {error === null ? null : (
          <p role="alert" className="text-destructive-foreground text-xs">
            {error}
          </p>
        )}
      </section>
    );
  }

  if (!ready) return <LoadingRows />;

  return (
    <section aria-labelledby="review-yours" className="flex flex-col gap-3">
      <h3 id="review-yours" className="font-semibold text-sm">
        Your review
      </h3>
      {saveProblem === null ? null : (
        <Alert variant="warning">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{saveProblem}</AlertDescription>
          {onRetrySave === null ? null : (
            <AlertAction>
              <Button size="compact" variant="outline" onClick={onRetrySave}>
                Save again
              </Button>
            </AlertAction>
          )}
        </Alert>
      )}
      {drafts.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          Select lines in the diff to comment on them, or write a summary below.
        </p>
      ) : (
        <ul className="flex flex-col">
          {drafts.map((draft) => (
            <li key={draft.id} className="flex items-center gap-1 border-t py-1.5 last:border-b">
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-col rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => onJump(draft)}
              >
                <span className="truncate font-mono text-xs">{draft.path}</span>
                <span className="truncate text-muted-foreground text-xs">
                  {lineRangeLabel(draft)}
                  {draft.commitId === commitId ? "" : ", outdated"}
                  {draft.suggestion === null ? "" : ", with a suggestion"}
                  {draft.body.trim() === "" ? "" : `: ${draft.body.trim()}`}
                </span>
              </button>
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={`Remove the comment on ${draft.path}, ${lineRangeLabel(draft)}`}
                onClick={() => onRemoveDraft(draft.id)}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Textarea
        aria-label="Review summary"
        placeholder="Summary (optional for an approval)"
        value={body}
        onChange={(change) => onChange({ ...review, body: change.target.value })}
      />
      <RadioGroup
        aria-label="Verdict"
        value={event}
        onValueChange={(value) => onChange({ ...review, event: value as ReviewEvent })}
      >
        {EVENTS.map((option) => (
          <label key={option.value} className="flex items-start gap-2.5 text-sm">
            <Radio className="mt-0.5" value={option.value} />
            <span className="flex flex-col">
              <span>{EVENT_LABEL[option.value]}</span>
              <span className="text-muted-foreground text-xs">{option.hint}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      <div>
        <Button
          size="sm"
          variant="outline"
          disabled={blocker !== null || action.pending !== null}
          onClick={() =>
            void action
              .run("preview", () => preview(submission))
              .then((result) => {
                if (result !== null) setShown(result);
              })
          }
        >
          {action.pending === "preview" ? <Spinner /> : null}
          Check what will be posted
        </Button>
      </div>
      {blocker === null ? null : <p className="text-muted-foreground text-xs">{blocker}</p>}
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {error}
        </p>
      )}
    </section>
  );
}
