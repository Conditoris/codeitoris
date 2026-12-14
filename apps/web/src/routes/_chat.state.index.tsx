import { createFileRoute } from "@tanstack/react-router";

import { StatePage } from "../conditoris/state/StatePage";

/** `move` holds the ids of the moves whose window is open, comma separated. */
export const Route = createFileRoute("/_chat/state/")({
  validateSearch: (raw: Record<string, unknown>): { move?: string } =>
    typeof raw.move === "string" && raw.move !== "" ? { move: raw.move } : {},
  component: StatePage,
});
