import { createFileRoute } from "@tanstack/react-router";

import { SummaryPage } from "../conditoris/summaries/SummaryPage";

function SummaryRoute() {
  const { summaryId } = Route.useParams();
  return <SummaryPage key={summaryId} summaryId={summaryId} />;
}

/** A smart summary link's deep link, `codeitoris://app/summaries/<id>`, opens here. */
export const Route = createFileRoute("/_chat/summaries/$summaryId")({
  component: SummaryRoute,
});
