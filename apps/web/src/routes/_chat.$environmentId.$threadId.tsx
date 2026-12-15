import { createFileRoute } from "@tanstack/react-router";

import { openThreadInIde } from "../conditoris/ide/sessionView";

// _chat owns ChatView; omitting component avoids fetching an empty code-split chunk on entry.
export const Route = createFileRoute("/_chat/$environmentId/$threadId")({
  beforeLoad: openThreadInIde,
});
