import { createFileRoute } from "@tanstack/react-router";

import { LearningsPage } from "../conditoris/learnings/LearningsPage";

/** `learning` opens that learning in the side panel. */
export const Route = createFileRoute("/_chat/learnings")({
  validateSearch: (raw: Record<string, unknown>): { learning?: string } =>
    typeof raw.learning === "string" && raw.learning !== "" ? { learning: raw.learning } : {},
  component: LearningsPage,
});
