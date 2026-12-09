import { createFileRoute } from "@tanstack/react-router";

import { TicketsPage } from "../conditoris/tickets/TicketsPage";

/** `ticket` opens that ticket, by its key, in the side panel. */
export const Route = createFileRoute("/_chat/tickets")({
  validateSearch: (raw: Record<string, unknown>): { ticket?: string } =>
    typeof raw.ticket === "string" && raw.ticket !== "" ? { ticket: raw.ticket } : {},
  component: TicketsPage,
});
