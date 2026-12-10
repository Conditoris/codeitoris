import { createFileRoute } from "@tanstack/react-router";

import { ChangelogPage } from "../conditoris/deploy/ChangelogPage";

function ChangelogRoute() {
  const { releaseId } = Route.useParams();
  return <ChangelogPage key={releaseId} releaseId={releaseId} />;
}

/** A release's players' changelog, to edit and copy for Discord. */
export const Route = createFileRoute("/_chat/deploy/changelog/$releaseId")({
  component: ChangelogRoute,
});
