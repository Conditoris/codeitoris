/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { useAction } from "../useAction";
import { devServersApi } from "./devServersApi";
import type { QueuedView } from "./devServerSchemas";
import { useMyLeasesStore } from "./myLeasesStore";

/** Takes a place out of the queue, so the session that asked is not handed the server later. */
export function LeaveQueueButton({ place }: { readonly place: QueuedView }) {
  const action = useAction<"leave">();
  const id = place.id ?? null;
  if (id === null) return null;
  const leave = () =>
    void action
      .run("leave", () => devServersApi.leaveQueue(id))
      .then((mine) => {
        if (mine !== null) useMyLeasesStore.setState({ mine, loadError: null });
      });
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="xs" variant="ghost-muted" disabled={action.pending !== null} onClick={leave}>
        {action.pending === "leave" ? <Spinner /> : null}
        Leave the queue
      </Button>
      {action.errorFor("leave") === null ? null : (
        <span role="alert" className="text-destructive-foreground text-xs">
          {action.errorFor("leave")}
        </span>
      )}
    </div>
  );
}
