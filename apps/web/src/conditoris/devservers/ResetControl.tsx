/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { useAction } from "../useAction";
import type { ResetBlock } from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { DevServerView } from "./devServerSchemas";

const BLOCKED: Record<Exclude<ResetBlock, null>, string> = {
  busy: "Reset is available once the current change finishes.",
  held: "Nobody can reset a server someone else holds. Reset it when it's free, or ask them.",
  untracked:
    "Codeitoris never saw this server in image mode, so it doesn't know which image to reset it to.",
};

/**
 * Reset to the tracked image, the way back from a server too messy to reason about. It wipes the
 * volume, so it asks first.
 */
export function ResetControl({
  server,
  block,
  onStarted,
}: {
  readonly server: DevServerView;
  readonly block: ResetBlock;
  readonly onStarted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const action = useAction<"reset">();
  const local = server.mode === "local";

  if (block !== null) {
    return <p className="text-muted-foreground text-xs">{BLOCKED[block]}</p>;
  }

  const reset = () =>
    void action
      .run("reset", () => devServersApi.reset(server.name))
      .then((operation) => {
        if (operation === null) return;
        setOpen(false);
        onStarted();
      });

  return (
    <>
      <Button
        size="xs"
        variant="ghost-destructive"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        Reset to tracked image
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!next && action.pending === null) setOpen(false);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset {server.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Codeitoris stops {server.name} and overwrites its volume from{" "}
              <span className="font-mono">{server.trackedImage}</span>, so files earlier sessions
              put there are gone.
              {local ? " It then converts the server back to local mode." : ""} Databases aren't
              touched. It takes a few minutes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {action.errorFor("reset") === null ? null : (
            <p role="alert" className="px-6 text-destructive-foreground text-sm">
              {action.errorFor("reset")}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={action.pending !== null}
              onClick={reset}
            >
              {action.pending === "reset" ? <Spinner /> : null}
              Reset {server.name}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
