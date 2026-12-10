import { createFileRoute } from "@tanstack/react-router";

import { DEPLOY_PAGES_ON } from "../conditoris/deploy/deployApi";
import { DeployOff } from "../conditoris/deploy/DeployOff";
import { ConfirmPage } from "../conditoris/deploy/ConfirmPage";

function ConfirmRoute() {
  const { actionId } = Route.useParams();
  return <ConfirmPage key={actionId} actionId={actionId} />;
}

/** A pending action's confirm screen, opened from the banner, the inbox or the Deploy tab. */
export const Route = createFileRoute("/_chat/deploy/actions/$actionId")({
  component: DEPLOY_PAGES_ON ? ConfirmRoute : DeployOff,
});
