import type { PullKey } from "./reviewApi";

/**
 * Starts an agent session in the `review` role on a pull request, at the head the member is
 * reading. Phase 6 builds it.
 */
export type StartReviewSession = (pull: PullKey, headSha: string) => Promise<void>;

/** Null until phase 6, which sets it and adds the action that calls it to the review page header. */
export const startReviewSession: StartReviewSession | null = null;
