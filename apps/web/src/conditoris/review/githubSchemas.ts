import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/github` routes as the review pages read them. Timestamps are
 * ISO-8601. See plan section 7.6.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** `state` is `open`, `closed` or `merged`. `dependsOn` holds `owner/repo#123` refs. */
export const PullSummaryView = Schema.Struct({
  repo: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  state: Schema.String,
  draft: Schema.Boolean,
  author: Schema.String,
  url: Schema.String,
  headRef: Schema.String,
  baseRef: Schema.String,
  headSha: Schema.String,
  approved: Schema.Boolean,
  updatedAt: Schema.String,
  mergedAt: optional(Schema.String),
  dependsOn: Schema.optionalKey(Schema.Array(Schema.String)),
  sessionId: optional(Schema.String),
});
export type PullSummaryView = typeof PullSummaryView.Type;

/** `author` is null for a deleted GitHub account. */
export const CommentView = Schema.Struct({
  id: Schema.Number,
  author: Schema.NullOr(Schema.String),
  body: Schema.String,
  createdAt: Schema.String,
});
export type CommentView = typeof CommentView.Type;

/** `state` is `APPROVED`, `CHANGES_REQUESTED`, `COMMENTED` or `DISMISSED`. */
export const ReviewView = Schema.Struct({
  id: Schema.Number,
  author: Schema.NullOr(Schema.String),
  state: Schema.String,
  body: Schema.String,
  commitId: Schema.NullOr(Schema.String),
  submittedAt: Schema.NullOr(Schema.String),
});
export type ReviewView = typeof ReviewView.Type;

/** `line` is null once the thread is outdated. `side` is `RIGHT` or `LEFT`. */
export const ThreadView = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  rootCommentId: Schema.Number,
  path: Schema.String,
  line: Schema.NullOr(Schema.Number),
  side: Schema.NullOr(Schema.String),
  resolved: Schema.Boolean,
  outdated: Schema.Boolean,
  comments: Schema.Array(CommentView),
});
export type ThreadView = typeof ThreadView.Type;

export const PullView = Schema.Struct({
  pull: PullSummaryView,
  reviews: Schema.Array(ReviewView),
  threads: Schema.Array(ThreadView),
});
export type PullView = typeof PullView.Type;

export const PreviewComment = Schema.Struct({
  path: Schema.String,
  line: Schema.Number,
  side: Schema.String,
  body: Schema.String,
  startLine: optional(Schema.Number),
});
export type PreviewComment = typeof PreviewComment.Type;

/** `postsAs` is null until the member has authorised the App; `refusal` says why it would fail. */
export const ReviewPreview = Schema.Struct({
  event: Schema.String,
  commitId: Schema.String,
  body: Schema.String,
  comments: Schema.Array(PreviewComment),
  postsAs: optional(Schema.String),
  refusal: optional(Schema.String),
});
export type ReviewPreview = typeof ReviewPreview.Type;

/** `method` is `squash`, `merge` or `rebase`, from the catalogue. */
export const MergeView = Schema.Struct({ method: Schema.String, pull: PullSummaryView });
export type MergeView = typeof MergeView.Type;

export type ReviewEvent = "approve" | "request_changes" | "comment";

/** The member's saved, unsubmitted review. `updatedAt` is null when nothing is saved. */
export const ReviewDraftView = Schema.Struct({
  event: Schema.optionalKey(Schema.NullOr(Schema.String)),
  body: Schema.String,
  comments: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      line: Schema.Number,
      body: Schema.String,
      side: Schema.String,
      startLine: Schema.optionalKey(Schema.NullOr(Schema.Number)),
      suggestion: Schema.optionalKey(Schema.NullOr(Schema.String)),
      commitId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
  updatedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type ReviewDraftView = typeof ReviewDraftView.Type;

export interface ReviewCommentRequest {
  readonly path: string;
  readonly line: number;
  readonly body: string;
  readonly side: "RIGHT" | "LEFT";
  readonly startLine?: number;
  readonly suggestion?: string;
}

/** A review saved before it is submitted. It may be incomplete. */
export interface ReviewDraftRequest {
  readonly event: ReviewEvent;
  readonly body: string;
  /** `commitId` is the head each comment was written against. */
  readonly comments: ReadonlyArray<ReviewCommentRequest & { readonly commitId: string | null }>;
}

export interface ReviewSubmission {
  readonly event: ReviewEvent;
  readonly commitId: string;
  readonly body: string;
  readonly comments: ReadonlyArray<ReviewCommentRequest>;
}

/** `patch` is null where GitHub sends no hunks: a binary file, a rename with no edits, or one too large. */
export const DiffFileView = Schema.Struct({
  path: Schema.String,
  previousPath: optional(Schema.String),
  status: Schema.String,
  patch: optional(Schema.String),
});
export type DiffFileView = typeof DiffFileView.Type;

/** A pull request's files at `headSha`, read from GitHub by the backend. */
export const PullDiffView = Schema.Struct({
  baseSha: Schema.String,
  headSha: Schema.String,
  files: Schema.Array(DiffFileView),
  partial: Schema.Boolean,
});
export type PullDiffView = typeof PullDiffView.Type;

/** Every file at `headSha`. `truncated` when GitHub stopped listing before the end. */
export const PullTreeView = Schema.Struct({
  headSha: Schema.String,
  files: Schema.Array(Schema.Struct({ path: Schema.String, size: Schema.Number })),
  truncated: Schema.Boolean,
});
export type PullTreeView = typeof PullTreeView.Type;

/** One file at `headSha`. `content` is null when `omitted` says why: `binary` or `too-large`. */
export const PullFileView = Schema.Struct({
  path: Schema.String,
  headSha: Schema.String,
  size: Schema.Number,
  content: optional(Schema.String),
  omitted: optional(Schema.String),
});
export type PullFileView = typeof PullFileView.Type;
