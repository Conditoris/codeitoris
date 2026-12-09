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

import { whenLabel } from "../state/statePresentation";
import { useAction } from "../useAction";
import { sizeLabel } from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { BackupView } from "./devServerSchemas";

type Pending = { readonly kind: "restore" | "delete"; readonly backup: BackupView };

/**
 * The panel's backups of a server. Codeitoris never takes or restores one on its own, so restore
 * and delete are the holder's call, each confirmed first.
 */
export function Backups({
  server,
  backups,
  holding,
  now,
  onDone,
  onRestoreStarted,
}: {
  readonly server: string;
  /** Null when the panel could not be read. */
  readonly backups: ReadonlyArray<BackupView> | null;
  /** One of the person's sessions holds the server, which restore and delete need. */
  readonly holding: boolean;
  readonly now: number;
  readonly onDone: (message: string) => void;
  /** The panel took the restore. Its progress is followed from the server's state. */
  readonly onRestoreStarted: (backup: string) => void;
}) {
  const [pending, setPending] = useState<Pending | null>(null);
  const action = useAction<"confirm">();

  if (backups === null) {
    return <p className="text-muted-foreground text-sm">The panel's backups could not be read.</p>;
  }
  if (backups.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No backups. A session takes one with devserver_backup_create before something risky.
      </p>
    );
  }

  const confirm = (target: Pending) =>
    void action
      .run("confirm", () =>
        target.kind === "restore"
          ? devServersApi.restoreBackup(server, target.backup.uuid)
          : devServersApi.deleteBackup(server, target.backup.uuid),
      )
      .then((done) => {
        if (done === null) return;
        setPending(null);
        if (target.kind === "restore") onRestoreStarted(target.backup.name);
        else onDone(done.message);
      });

  return (
    <>
      <ul aria-label="Backups" className="flex flex-col">
        {backups.map((backup) => (
          <li key={backup.uuid} className="flex items-center gap-2 border-t py-2 text-sm">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{backup.name}</span>
              <span className="text-muted-foreground text-xs">
                {whenLabel(backup.createdAt, now)} · {sizeLabel(backup.bytes)}
                {backup.successful
                  ? ""
                  : backup.completedAt == null
                    ? " · in progress"
                    : " · failed"}
              </span>
            </span>
            {holding && backup.successful ? (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setPending({ kind: "restore", backup })}
                >
                  Restore
                </Button>
                <Button
                  size="xs"
                  variant="ghost-destructive"
                  onClick={() => setPending({ kind: "delete", backup })}
                >
                  Delete
                </Button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {holding ? null : (
        <p className="text-muted-foreground text-xs">
          Restore and delete need one of your sessions to hold the server.
        </p>
      )}
      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && action.pending === null) setPending(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.kind === "delete"
                ? `Delete backup "${pending.backup.name}"?`
                : `Restore "${pending?.backup.name}" on ${server}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.kind === "delete"
                ? "The panel removes it for good."
                : `The panel stops ${server} and overwrites its files with the backup. Only files are restored. Databases aren't touched.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {action.errorFor("confirm") === null ? null : (
            <p role="alert" className="px-6 text-destructive-foreground text-sm">
              {action.errorFor("confirm")}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              variant="destructive"
              disabled={pending === null || action.pending !== null}
              onClick={() => {
                if (pending !== null) confirm(pending);
              }}
            >
              {action.pending === "confirm" ? <Spinner /> : null}
              {pending?.kind === "delete" ? "Delete backup" : "Restore backup"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
