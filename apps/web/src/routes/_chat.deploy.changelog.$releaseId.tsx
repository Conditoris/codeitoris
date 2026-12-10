import { createFileRoute } from "@tanstack/react-router";

import { ChangelogPage } from "../conditoris/deploy/ChangelogPage";

function ChangelogRoute() {
  const { releaseId } = Route.useParams();
  const { network, id } = Route.useSearch();
  return (
    <ChangelogPage
      key={`${network}:${releaseId}:${id}`}
      network={network}
      release={releaseId}
      releaseId={id}
    />
  );
}

/**
 * A release's players' changelog, to edit and copy for Discord, and what the backend knows about
 * the release. `releaseId` is the release's name, as the backend keys a changelog by network and
 * name. The `id` search is the release's id, which its classification, error signal and promotion
 * are read by.
 */
export const Route = createFileRoute("/_chat/deploy/changelog/$releaseId")({
  validateSearch: (raw: Record<string, unknown>): { network: string; id: string } => ({
    network: typeof raw.network === "string" ? raw.network : "",
    id: typeof raw.id === "string" ? raw.id : "",
  }),
  component: ChangelogRoute,
});
