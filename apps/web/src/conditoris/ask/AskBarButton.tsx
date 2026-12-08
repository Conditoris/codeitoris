/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { MessageSquareTextIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { askShortcutLabel } from "./askShortcut";
import { useAskStore } from "./askStore";

/** The ask bar in a page header. It opens the ask dialog, which the shortcut also opens. */
export function AskBarButton() {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const setOpen = useAskStore((state) => state.setOpen);
  if (!signedIn) return null;
  return (
    <Button variant="outline" size="sm" className="ms-auto shrink-0" onClick={() => setOpen(true)}>
      <MessageSquareTextIcon aria-hidden />
      Ask
      <Kbd className="max-sm:hidden">{askShortcutLabel()}</Kbd>
    </Button>
  );
}
