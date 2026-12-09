import { useOpenSessionDraft } from "../ide/useOpenSessionDraft";
import type { PullKey, StartReviewSession } from "./reviewApi";
import { pullRefLabel } from "./reviewModel";

const reviewPrompt = (pull: PullKey, headSha: string) =>
  [
    `Review ${pullRefLabel(pull)} at ${headSha}.`,
    `First call session_open with role "review". Then fetch the pull request's head with`,
    `\`git fetch origin pull/${pull.number}/head\` and check out ${headSha} detached.`,
    "Read the change, run what tests cover it, and tell me what you would ask the author to change.",
  ].join(" ");

/**
 * Opens a review session's chat draft on the pull request's repository, or null when no project
 * on this machine holds that repository.
 */
export function useStartReviewSession(pull: PullKey | null): StartReviewSession | null {
  const { canOpen, open } = useOpenSessionDraft();
  if (pull === null || !canOpen([pull.name])) return null;
  return async (key, headSha) => {
    const problem = await open([key.name], reviewPrompt(key, headSha));
    if (problem !== null) throw new Error(problem);
  };
}
