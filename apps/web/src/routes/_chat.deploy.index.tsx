import { createFileRoute } from "@tanstack/react-router";

import { DeployPage } from "../conditoris/deploy/DeployPage";

/** `network` is the network on show; the first one the member can deploy when absent. */
export const Route = createFileRoute("/_chat/deploy/")({
  validateSearch: (raw: Record<string, unknown>): { network?: string } =>
    typeof raw.network === "string" && raw.network !== "" ? { network: raw.network } : {},
  component: DeployPage,
});
