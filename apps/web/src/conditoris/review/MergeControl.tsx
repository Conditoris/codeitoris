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
import type { MergeView, PullSummaryView } from "./githubSchemas";

/**
 * Merging through the backend, which merges with the repository's method and no bypass, so
 * branch protection applies in full. The dialog pins the head the person saw: GitHub refuses the
 * merge if the branch moved since, and a refusal shows GitHub's own reason.
 */
export function MergeControl({
  pull,
  merge,
}: {
  readonly pull: PullSummaryView;
  readonly merge: (expectedHeadSha: string) => Promise<MergeView>;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const action = useAction<"merge">();
  const error = action.errorFor("merge");

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setConfirming(pull.headSha)}>
        Merge
      </Button>
      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open && action.pending === null) setConfirming(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Merge {pull.repo}#{pull.number} into {pull.baseRef}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Codeitoris merges commit{" "}
              <span className="font-mono">{(confirming ?? pull.headSha).slice(0, 7)}</span> with
              this repository's merge method. Branch protection applies in full, so GitHub may
              refuse, and then this shows why.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error === null ? null : (
            <p role="alert" className="px-6 text-destructive-foreground text-sm">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              Cancel
            </AlertDialogClose>
            <Button
              size="sm"
              disabled={confirming === null || action.pending !== null}
              onClick={() => {
                if (confirming === null) return;
                void action
                  .run("merge", () => merge(confirming))
                  .then((done) => {
                    if (done !== null) setConfirming(null);
                  });
              }}
            >
              {action.pending === null ? null : <Spinner />}
              Merge
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
