import { createFileRoute } from "@tanstack/react-router";

import { IdePage } from "../conditoris/ide/IdePage";
import { parseIdeSearch } from "../conditoris/ide/ideThread";

/** `env` and `thread` name the open session. `reviewDraft` names a session on another machine whose review draft is open. */
export const Route = createFileRoute("/_chat/ide")({
  validateSearch: parseIdeSearch,
  component: IdePage,
});
