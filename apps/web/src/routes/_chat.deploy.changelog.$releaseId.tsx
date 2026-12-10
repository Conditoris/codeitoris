import { createFileRoute } from "@tanstack/react-router";

import { ChangelogPage } from "../conditoris/deploy/ChangelogPage";

function ChangelogRoute() {
  const { releaseId } = Route.useParams();
  const { network } = Route.useSearch();
  return <ChangelogPage key={`${network}:${releaseId}`} network={network} releaseId={releaseId} />;
}

/**
 * A release's players' changelog, to edit and copy for Discord, and what the backend knows about
 * the release. `releaseId` is the release's id, as the backend keys a release by id.
 */
export const Route = createFileRoute("/_chat/deploy/changelog/$releaseId")({
  validateSearch: (raw: Record<string, unknown>): { network: string } => ({
    network: typeof raw.network === "string" ? raw.network : "",
  }),
  component: ChangelogRoute,
});
