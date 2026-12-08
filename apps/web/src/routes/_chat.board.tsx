import { createFileRoute } from "@tanstack/react-router";

import { BoardPage } from "../conditoris/board/BoardPage";

/** `task` is the task open in the side panel. */
export const Route = createFileRoute("/_chat/board")({
  validateSearch: (raw: Record<string, unknown>): { task?: string } =>
    typeof raw.task === "string" && raw.task !== "" ? { task: raw.task } : {},
  component: BoardPage,
});
