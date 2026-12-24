/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";

import { PageNavItem } from "../PageNavItem";
import { usePolledCount } from "../usePolledCount";
import { reviewApi } from "./reviewApi";

const loadWaitingCount = () => reviewApi.waiting().then((pulls) => pulls.length);

/** The Reviews page's sidebar entry, with how many pull requests wait for the member. */
export function ReviewsNavItem() {
  const waiting = usePolledCount(loadWaitingCount);
  return (
    <PageNavItem
      to="/reviews"
      label="Reviews"
      Icon={PullRequestGlyph.pullRequest}
      count={waiting}
      countLabel={`${waiting} waiting for your review`}
    />
  );
}
