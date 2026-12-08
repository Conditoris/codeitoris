import { createFileRoute } from "@tanstack/react-router";

import { StatePage } from "../conditoris/state/StatePage";

/** `network` is the network on show, or `global` for shared code. */
export const Route = createFileRoute("/_chat/state")({
  validateSearch: (raw: Record<string, unknown>): { network?: string } =>
    typeof raw.network === "string" && raw.network !== "" ? { network: raw.network } : {},
  component: StatePage,
});
