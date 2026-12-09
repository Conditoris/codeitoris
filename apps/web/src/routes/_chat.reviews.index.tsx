import { createFileRoute } from "@tanstack/react-router";

import { ReviewsPage } from "../conditoris/review/ReviewsPage";

export const Route = createFileRoute("/_chat/reviews/")({
  component: ReviewsPage,
});
