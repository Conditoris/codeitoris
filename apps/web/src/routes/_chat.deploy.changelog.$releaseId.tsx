import { createFileRoute } from "@tanstack/react-router";

import { ChangelogPage } from "../conditoris/deploy/ChangelogPage";

function ChangelogRoute() {
  const { releaseId } = Route.useParams();
  const { network } = Route.useSearch();
  return <ChangelogPage key={`${network}:${releaseId}`} network={network} release={releaseId} />;
}

/**
 * A release's players' changelog, to edit and copy for Discord. `releaseId` is the release's name,
 * as the backend keys its contents by network and name.
 */
export const Route = createFileRoute("/_chat/deploy/changelog/$releaseId")({
  validateSearch: (raw: Record<string, unknown>): { network: string } => ({
    network: typeof raw.network === "string" ? raw.network : "",
  }),
  component: ChangelogRoute,
});
