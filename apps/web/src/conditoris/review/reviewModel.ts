/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { FileDiffMetadata } from "@pierre/diffs";
import { parseGitRemoteRepository } from "@t3tools/shared/git";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";
import type {
  DiffFileView,
  PullSummaryView,
  ReviewCommentRequest,
  ReviewDraftRequest,
  ReviewDraftView,
  ReviewEvent,
  ReviewSubmission,
  ReviewView,
  ThreadView,
} from "./githubSchemas";
import type { PullKey } from "./reviewApi";

/** `owner/repo#123`, as `Depends-on` lines and task records write a pull request. */
export function parsePullRef(ref: string): PullKey | null {
  const match = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(ref.trim());
  if (match === null) return null;
  const number = Number(match[3]);
  return number > 0 ? { owner: match[1]!, name: match[2]!, number } : null;
}

export function pullKeyOf(pull: Pick<PullSummaryView, "repo" | "number">): PullKey | null {
  const [owner, name, ...rest] = pull.repo.split("/");
  if (owner === undefined || name === undefined || rest.length > 0) return null;
  return { owner, name, number: pull.number };
}

export const pullRefLabel = (key: PullKey) => `${key.owner}/${key.name}#${key.number}`;

export interface PullState {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
}

export function pullState(pull: Pick<PullSummaryView, "state" | "draft" | "approved">): PullState {
  if (pull.state === "merged") return { tone: "success", glyph: "done", label: "Merged" };
  if (pull.state === "closed") return { tone: "neutral", glyph: "ended", label: "Closed" };
  if (pull.draft) return { tone: "neutral", glyph: "not-started", label: "Draft" };
  if (pull.approved) return { tone: "success", glyph: "done", label: "Approved" };
  return { tone: "info", glyph: "attention", label: "In review" };
}

/** A comment the member is writing, kept on this page until the review goes out. */
export interface DraftComment {
  readonly id: string;
  readonly path: string;
  readonly side: "RIGHT" | "LEFT";
  readonly line: number;
  readonly startLine: number | null;
  readonly body: string;
  /** Replacement code for the lines, posted as a suggestion block. */
  readonly suggestion: string | null;
  /** The head the lines were read at. Null for a draft saved before drafts kept it. */
  readonly commitId: string | null;
}

/** A comment as the diff makes it, before the page stamps the commit on it. */
export type NewDraftComment = Omit<DraftComment, "commitId">;

/**
 * Why comments written on an older head stop the review, or null. Their lines may have moved, so
 * they go out only once the member adds them again on the head they are reading.
 */
export function outdatedBlocker(
  drafts: ReadonlyArray<DraftComment>,
  commitId: string,
): string | null {
  const outdated = drafts.filter((draft) => draft.commitId !== commitId).length;
  if (outdated === 0) return null;
  const which = outdated === 1 ? "1 comment was" : `${outdated} comments were`;
  return `${which} written on an older commit. Remove them and add them again on the new lines.`;
}

export function lineRangeLabel(draft: Pick<DraftComment, "line" | "startLine">) {
  return draft.startLine === null ? `line ${draft.line}` : `lines ${draft.startLine}-${draft.line}`;
}

function toRequest(draft: DraftComment): ReviewCommentRequest {
  return {
    path: draft.path,
    line: draft.line,
    side: draft.side,
    body: draft.body.trim(),
    ...(draft.startLine === null ? {} : { startLine: draft.startLine }),
    ...(draft.suggestion === null ? {} : { suggestion: draft.suggestion }),
  };
}

export function toSubmission(
  event: ReviewEvent,
  commitId: string,
  body: string,
  drafts: ReadonlyArray<DraftComment>,
): ReviewSubmission {
  return { event, commitId, body: body.trim(), comments: drafts.map(toRequest) };
}

/** Why the review can't go out yet, or null. GitHub takes an approval with nothing else. */
export function submissionBlocker(
  event: ReviewEvent,
  body: string,
  drafts: ReadonlyArray<DraftComment>,
): string | null {
  if (event === "approve" || body.trim() !== "" || drafts.length > 0) return null;
  return event === "request_changes"
    ? "Say what needs to change, in the summary or on a line."
    : "Write a summary or a comment on a line first.";
}

const GITHUB_EVENT: Record<string, ReviewEvent> = {
  APPROVE: "approve",
  REQUEST_CHANGES: "request_changes",
  COMMENT: "comment",
};

/** What the member has written and not yet submitted. */
export interface WrittenReview {
  readonly event: ReviewEvent;
  readonly body: string;
  readonly drafts: ReadonlyArray<DraftComment>;
}

export const EMPTY_REVIEW: WrittenReview = { event: "comment", body: "", drafts: [] };

export const isEmptyReview = (review: WrittenReview) =>
  review.body.trim() === "" && review.drafts.length === 0 && review.event === "comment";

export function fromSavedDraft(saved: ReviewDraftView): WrittenReview {
  const event = saved.event == null ? undefined : GITHUB_EVENT[saved.event.toUpperCase()];
  return {
    event: event ?? "comment",
    body: saved.body,
    drafts: saved.comments.map((comment, index) => ({
      id: `saved-${index}`,
      path: comment.path,
      side: comment.side === "LEFT" ? "LEFT" : "RIGHT",
      line: comment.line,
      startLine: comment.startLine ?? null,
      body: comment.body,
      suggestion: comment.suggestion ?? null,
      commitId: comment.commitId ?? null,
    })),
  };
}

/** Unlike a submission, keeps the text as typed so reopening the draft shows it unchanged. */
export function toDraftRequest(review: WrittenReview): ReviewDraftRequest {
  return {
    event: review.event,
    body: review.body,
    comments: review.drafts.map((draft) => ({
      ...toRequest(draft),
      body: draft.body,
      commitId: draft.commitId,
    })),
  };
}

export const EVENT_LABEL: Record<ReviewEvent, string> = {
  approve: "Approve",
  request_changes: "Request changes",
  comment: "Comment",
};

export const eventLabelOf = (githubEvent: string) => {
  const event = GITHUB_EVENT[githubEvent.toUpperCase()];
  return event === undefined ? githubEvent : EVENT_LABEL[event];
};

/** The new-side text of lines `start` to `end`, or null when any of them is outside the diff. */
export function newSideText(file: FileDiffMetadata, start: number, end: number): string | null {
  const lines: string[] = [];
  for (let line = start; line <= end; line++) {
    const hunk = file.hunks.find(
      (candidate) =>
        line >= candidate.additionStart && line < candidate.additionStart + candidate.additionCount,
    );
    const text =
      hunk === undefined
        ? undefined
        : file.additionLines[hunk.additionLineIndex + line - hunk.additionStart];
    if (text === undefined) return null;
    lines.push(text.replace(/\r?\n$/, ""));
  }
  return lines.join("\n");
}

export interface FileThreads {
  readonly path: string;
  readonly threads: ReadonlyArray<ThreadView>;
  readonly open: number;
}

/** Threads grouped by file, files in path order, open threads first within a file. */
export function threadsByPath(threads: ReadonlyArray<ThreadView>): ReadonlyArray<FileThreads> {
  const grouped = new Map<string, ThreadView[]>();
  for (const thread of threads) {
    const list = grouped.get(thread.path);
    if (list === undefined) grouped.set(thread.path, [thread]);
    else list.push(thread);
  }
  return [...grouped.entries()]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([path, list]) => ({
      path,
      threads: list.toSorted((a, b) => Number(a.resolved) - Number(b.resolved)),
      open: list.filter((thread) => !thread.resolved).length,
    }));
}

/** A thread GitHub can still place on a line of the diff on show. */
export const isPlaced = (thread: ThreadView) => !thread.outdated && thread.line !== null;

/** The last path segment, for a file list that has the directory on its own line. */
export function splitPath(path: string): { readonly folder: string; readonly file: string } {
  const slash = path.lastIndexOf("/");
  return slash === -1
    ? { folder: "", file: path }
    : { folder: path.slice(0, slash), file: path.slice(slash + 1) };
}

const VERDICT_LABEL: Record<string, string> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "requested changes",
  COMMENTED: "commented",
  DISMISSED: "was dismissed",
};

/** Each reviewer's standing verdict: their latest approval or change request, else a comment. */
export function latestVerdicts(
  reviews: ReadonlyArray<ReviewView>,
): ReadonlyArray<{ readonly author: string; readonly state: string; readonly label: string }> {
  const byAuthor = new Map<string, ReviewView>();
  for (const review of reviews.toSorted((a, b) =>
    (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""),
  )) {
    if (review.author === null) continue;
    const current = byAuthor.get(review.author);
    if (current === undefined || review.state !== "COMMENTED" || current.state === "COMMENTED") {
      byAuthor.set(review.author, review);
    }
  }
  return [...byAuthor.values()].map((review) => ({
    author: review.author!,
    state: review.state,
    label: VERDICT_LABEL[review.state] ?? review.state.toLowerCase(),
  }));
}

/** Lines added and removed in one file of a parsed patch. */
export function fileStat(file: FileDiffMetadata) {
  let additions = 0;
  let deletions = 0;
  for (const hunk of file.hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }
  return { additions, deletions };
}

/** `owner/name` of a project's GitHub remote, lower-cased, or null for any other host. */
export function gitHubRepoOfRemote(remoteUrl: string | undefined): string | null {
  if (remoteUrl === undefined) return null;
  const parsed = parseGitRemoteRepository(remoteUrl);
  if (parsed === null || (parsed.host !== "github.com" && parsed.host !== "www.github.com")) {
    return null;
  }
  return parsed.path.split("/").length === 2 ? parsed.path.toLowerCase() : null;
}

/** The extended header lines git writes for a file GitHub calls added, removed or renamed. */
function gitHeaderOf(file: DiffFileView, before: string): string {
  if (file.status === "added") return "new file mode 100644\n";
  if (file.status === "removed") return "deleted file mode 100644\n";
  if (before === file.path) return "";
  // The parser reads a rename's type from this line; GitHub sends no similarity, and a patch means edits.
  return `similarity index 50%\nrename from ${before}\nrename to ${file.path}\n`;
}

/**
 * GitHub's per-file hunks as one unified diff, for the parser a checkout's diff goes through.
 * Files GitHub sent no hunks for are left out.
 */
export function unifiedPatchOf(files: ReadonlyArray<DiffFileView>): string {
  return files
    .flatMap((file) => {
      if (file.patch == null) return [];
      const before = file.previousPath ?? file.path;
      const oldName = file.status === "added" ? "/dev/null" : `a/${before}`;
      const newName = file.status === "removed" ? "/dev/null" : `b/${file.path}`;
      const patch = file.patch.endsWith("\n") ? file.patch : `${file.patch}\n`;
      return [
        `diff --git a/${before} b/${file.path}\n${gitHeaderOf(file, before)}--- ${oldName}\n+++ ${newName}\n${patch}`,
      ];
    })
    .join("");
}
