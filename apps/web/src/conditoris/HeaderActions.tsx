import { AskBarButton } from "./ask/AskBarButton";
import { InboxButton } from "./inbox/InboxButton";

/** What Codeitoris adds to every page header: the inbox and the ask bar. */
export function HeaderActions() {
  return (
    <div className="ms-auto flex shrink-0 items-center gap-1">
      <InboxButton />
      <AskBarButton />
    </div>
  );
}
