/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useNavigate, useParams } from "@tanstack/react-router";
import { PanelsTopLeftIcon } from "lucide-react";

import { Button } from "~/components/ui/button";

import { IDE_PATH } from "./ideThread";

/** In a chat's header, moves that chat to the IDE page. The IDE page has the way back. */
export function OpenInIdeButton() {
  const navigate = useNavigate();
  const { environmentId, threadId } = useParams({ strict: false });
  if (environmentId === undefined || threadId === undefined) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 max-md:hidden"
      aria-label="Open in the IDE view"
      title="Open in the IDE view"
      onClick={() =>
        void navigate({ to: IDE_PATH, search: { env: environmentId, thread: threadId } })
      }
    >
      <PanelsTopLeftIcon aria-hidden />
    </Button>
  );
}
