import * as Schema from "effect/Schema";

/**
 * The review page's checkout of a pull request on this machine. `POST /api/conditoris/review-checkout`
 * fetches the pull request into a worktree of the project, detached at the reviewed commit, and
 * answers with what the page shows. The person's own checkout is never touched.
 */

export const ReviewCheckoutRequest = Schema.Struct({
  /** The project's folder on this machine. */
  folder: Schema.String,
  /** `owner/name` on GitHub, which picks the remote to fetch from. */
  repo: Schema.String,
  number: Schema.Int,
  commit: Schema.String,
  baseRef: Schema.String,
});
export type ReviewCheckoutRequest = typeof ReviewCheckoutRequest.Type;

export const ReviewCheckoutView = Schema.Struct({
  /** The worktree, detached at `commit`. */
  path: Schema.String,
  commit: Schema.String,
  /** Where the pull request's branch left its base, the old side of every file. */
  mergeBase: Schema.String,
  /** `git diff` from `mergeBase` to `commit`, the same files GitHub lists. */
  patch: Schema.String,
  /** Changed files git counts as binary, which have no hunks. */
  binary: Schema.Array(Schema.String),
  /** Every file at `commit`. */
  tree: Schema.Array(Schema.String),
});
export type ReviewCheckoutView = typeof ReviewCheckoutView.Type;

export const RemoveReviewCheckoutRequest = Schema.Struct({
  folder: Schema.String,
  number: Schema.Int,
});
export type RemoveReviewCheckoutRequest = typeof RemoveReviewCheckoutRequest.Type;

export const ReviewCheckoutFile = Schema.Struct({ contents: Schema.String });
export type ReviewCheckoutFile = typeof ReviewCheckoutFile.Type;
