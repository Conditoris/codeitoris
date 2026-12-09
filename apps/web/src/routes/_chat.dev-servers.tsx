import { createFileRoute } from "@tanstack/react-router";

import { DevServersPage } from "../conditoris/devservers/DevServersPage";

/** `server` is the dev server open in the side panel, by its panel name. */
export const Route = createFileRoute("/_chat/dev-servers")({
  validateSearch: (raw: Record<string, unknown>): { server?: string } =>
    typeof raw.server === "string" && raw.server !== "" ? { server: raw.server } : {},
  component: DevServersPage,
});
