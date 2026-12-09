/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { useAction } from "../useAction";
import { clockOf, waitingLine } from "./devServerModel";
import { devServersApi } from "./devServersApi";
import type { LeaseView } from "./devServerSchemas";
import { useMyLeasesStore } from "./myLeasesStore";

/**
 * A lease near its 2-hour cap. Agents can't extend their own leases, so the person confirms here,
 * seeing who waits for the server first.
 */
export function ExtensionRow({
  lease,
  primary = false,
}: {
  readonly lease: LeaseView;
  /** The page's one primary button; the inbox uses an outline one. */
  readonly primary?: boolean;
}) {
  const load = useMyLeasesStore((state) => state.load);
  const action = useAction<"extend">();
  const extend = () =>
    void action
      .run("extend", () => devServersApi.extend(lease.id))
      .then((extended) => {
        if (extended !== null) void load();
      });

  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm">
          Your lease on {lease.server} reaches its 2-hour cap at {clockOf(lease.capAt)}.
        </span>
        <span className="text-muted-foreground text-xs">
          {lease.purpose} · {waitingLine(lease.waiting ?? [])} Without your OK it ends 10 minutes
          after the cap.
        </span>
        {action.errorFor("extend") === null ? null : (
          <span role="alert" className="text-destructive-foreground text-xs">
            {action.errorFor("extend")}
          </span>
        )}
      </div>
      <Button
        size="sm"
        variant={primary ? "default" : "outline"}
        disabled={action.pending !== null}
        onClick={extend}
      >
        {action.pending === "extend" ? <Spinner /> : null}
        Extend 2 hours
      </Button>
    </div>
  );
}
