/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { useAction } from "../useAction";
import type { RestoreStage } from "./devServerModel";
import { devServersApi } from "./devServersApi";

/** Follows a restore started from the app until the panel has written the files. */
export function RestoreProgress({
  server,
  backup,
  stage,
  holding,
  onStarted,
}: {
  readonly server: string;
  readonly backup: string;
  readonly stage: RestoreStage;
  readonly holding: boolean;
  readonly onStarted: (message: string) => void;
}) {
  const action = useAction<"start">();
  const start = () =>
    void action
      .run("start", () => devServersApi.start(server))
      .then((done) => {
        if (done !== null) onStarted(done.message);
      });

  if (stage === "restoring") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <Spinner className="size-3.5" />
        Restoring "{backup}". The panel stopped {server} and is writing the files.
      </p>
    );
  }
  if (stage === "unknown") {
    return (
      <p role="status" className="text-sm">
        Codeitoris can't tell whether the restore of "{backup}" finished, because the panel isn't
        answering or is still restoring. Check {server} on the panel before you start it.
      </p>
    );
  }
  if (stage === "started") {
    return (
      <p role="status" className="text-sm">
        Restored "{backup}". {server} is running again.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <p role="status" className="flex-1 text-sm">
          Restored "{backup}". {server} is stopped.
        </p>
        {holding ? (
          <Button size="xs" variant="outline" disabled={action.pending !== null} onClick={start}>
            {action.pending === "start" ? <Spinner /> : null}
            Start
          </Button>
        ) : null}
      </div>
      {action.errorFor("start") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {action.errorFor("start")}
        </p>
      )}
    </div>
  );
}
