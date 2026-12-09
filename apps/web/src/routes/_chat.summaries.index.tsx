import type { SummaryList } from "@conditoris/client/summaries";
import { createFileRoute } from "@tanstack/react-router";

import { SummariesPage } from "../conditoris/summaries/SummariesPage";
import { isSummaryList } from "../conditoris/summaries/summaryModel";

function SummariesRoute() {
  const { list } = Route.useSearch();
  return <SummariesPage list={list ?? "recent"} />;
}

/** `list` picks mine, shared or recent; recent when absent. */
export const Route = createFileRoute("/_chat/summaries/")({
  validateSearch: (raw: Record<string, unknown>): { list?: SummaryList } =>
    isSummaryList(raw.list) ? { list: raw.list } : {},
  component: SummariesRoute,
});
