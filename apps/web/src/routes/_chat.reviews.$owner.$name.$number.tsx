import { createFileRoute } from "@tanstack/react-router";

import { PullReviewPage } from "../conditoris/review/PullReviewPage";

function PullReviewRoute() {
  const { owner, name, number } = Route.useParams();
  const parsed = Number(number);
  return (
    <PullReviewPage
      pullKey={Number.isInteger(parsed) && parsed > 0 ? { owner, name, number: parsed } : null}
    />
  );
}

export const Route = createFileRoute("/_chat/reviews/$owner/$name/$number")({
  component: PullReviewRoute,
});
