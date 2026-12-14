/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useState } from "react";

import { Button } from "~/components/ui/button";

import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { HotfixWindow } from "./HotfixWindow";

/** Opens the hotfix window. Shown only to members with `deploy` on a network. */
export function HotfixButton() {
  const deployer = usePendingActionsStore((state) => state.deployer);
  const [open, setOpen] = useState(false);
  if (deployer !== true) return null;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Hotfix
      </Button>
      <HotfixWindow hotfixId={null} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
