import {
  type RemoveReviewCheckoutRequest,
  ReviewCheckoutFile,
  type ReviewCheckoutRequest,
  ReviewCheckoutView,
} from "@conditoris/client/reviewCheckout";
import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith, send } from "../codeitorisApi";
import { setupApi } from "../setup/setupApi";
import {
  CommentView,
  MergeView,
  PullDiffView,
  PullFileView,
  PullSummaryView,
  PullTreeView,
  PullView,
  type ReviewDraftRequest,
  ReviewDraftView,
  ReviewPreview,
  type ReviewSubmission,
  ReviewView,
  ThreadView,
} from "./githubSchemas";

/** A pull request as the backend's routes name it. */
export interface PullKey {
  readonly owner: string;
  readonly name: string;
  readonly number: number;
}

const decodeSummaries = decodeWith(Schema.decodeUnknownSync(Schema.Array(PullSummaryView)));
const decodePull = decodeWith(Schema.decodeUnknownSync(PullView));
const decodeDiff = decodeWith(Schema.decodeUnknownSync(PullDiffView));
const decodeTree = decodeWith(Schema.decodeUnknownSync(PullTreeView));
const decodeFile = decodeWith(Schema.decodeUnknownSync(PullFileView));
const decodePreview = decodeWith(Schema.decodeUnknownSync(ReviewPreview));
const decodeReview = decodeWith(Schema.decodeUnknownSync(ReviewView));
const decodeComment = decodeWith(Schema.decodeUnknownSync(CommentView));
const decodeThread = decodeWith(Schema.decodeUnknownSync(ThreadView));
const decodeMerge = decodeWith(Schema.decodeUnknownSync(MergeView));
const decodeDraft = decodeWith(Schema.decodeUnknownSync(ReviewDraftView));
const decodeCheckout = decodeWith(Schema.decodeUnknownSync(ReviewCheckoutView));
const decodeCheckoutFile = decodeWith(Schema.decodeUnknownSync(ReviewCheckoutFile));
const nothing = () => undefined;

const pullPath = ({ owner, name, number }: PullKey) =>
  `/github/pulls/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${number}`;

export const reviewApi = {
  authorisation: setupApi.gitHub,
  /** The GitHub page that authorises the App. */
  startAuthorisation: setupApi.startAppAuthorisation,
  openGitHubLinks: () => setupApi.openAccountLinks("github"),
  waiting: () => callBackend("GET", "/github/reviews/waiting", decodeSummaries),
  pull: (key: PullKey) => callBackend("GET", pullPath(key), decodePull),
  /** The files GitHub shows for the pull request at `commit`, for reading it without a checkout. */
  diff: (key: PullKey, commit: string) =>
    callBackend("GET", `${pullPath(key)}/diff`, decodeDiff, { query: { commit } }),
  /** Every file at `commit`, for browsing the whole project. */
  tree: (key: PullKey, commit: string) =>
    callBackend("GET", `${pullPath(key)}/tree`, decodeTree, { query: { commit } }),
  file: (key: PullKey, commit: string, path: string) =>
    callBackend("GET", `${pullPath(key)}/file`, decodeFile, { query: { commit, path } }),
  preview: (key: PullKey, submission: ReviewSubmission) =>
    callBackend("POST", `${pullPath(key)}/reviews/preview`, decodePreview, { body: submission }),
  submit: (key: PullKey, submission: ReviewSubmission) =>
    callBackend("POST", `${pullPath(key)}/reviews`, decodeReview, { body: submission }),
  reply: (key: PullKey, commentId: number, body: string) =>
    callBackend("POST", `${pullPath(key)}/comments/${commentId}/replies`, decodeComment, {
      body: { body },
    }),
  setResolved: (key: PullKey, rootCommentId: number, resolved: boolean) =>
    callBackend(
      "POST",
      `${pullPath(key)}/threads/${rootCommentId}/${resolved ? "resolve" : "unresolve"}`,
      decodeThread,
    ),
  draft: (key: PullKey) => callBackend("GET", `${pullPath(key)}/draft`, decodeDraft),
  saveDraft: (key: PullKey, draft: ReviewDraftRequest) =>
    callBackend("PUT", `${pullPath(key)}/draft`, decodeDraft, { body: draft }),
  discardDraft: (key: PullKey) => callBackend("DELETE", `${pullPath(key)}/draft`, nothing),
  merge: (key: PullKey, expectedHeadSha: string) =>
    callBackend("POST", `${pullPath(key)}/merge`, decodeMerge, { body: { expectedHeadSha } }),
};

/** The review checkout on this machine's server. See `@conditoris/client/reviewCheckout`. */
export const checkoutApi = {
  prepare: (request: ReviewCheckoutRequest) =>
    send("POST", `${LOCAL_API_PREFIX}/review-checkout`, request).then(decodeCheckout),
  remove: (request: RemoveReviewCheckoutRequest) =>
    send("POST", `${LOCAL_API_PREFIX}/review-checkout/remove`, request).then(nothing),
  /** A file at `commit` in the checkout at `folder`. */
  file: (folder: string, commit: string, path: string) =>
    send("GET", `${LOCAL_API_PREFIX}/review-checkout/file`, undefined, { folder, commit, path })
      .then(decodeCheckoutFile)
      .then((file) => file.contents),
};

/**
 * Starts an agent session in the `review` role on a pull request, at the head the member is
 * reading. `useStartReviewSession` makes one.
 */
export type StartReviewSession = (pull: PullKey, headSha: string) => Promise<void>;
