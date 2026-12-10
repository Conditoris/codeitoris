/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";

import { DEPLOY_DATA_SOURCE } from "./deployApi";
import { PendingActionRow } from "./PendingActionRow";
import { usePendingActionsStore } from "./pendingActionsStore";

/** The pending actions section of the inbox. Members without `deploy` never see it. */
export function InboxActions({
  waiting,
  reachable,
  now,
  onOpen,
}: {
  readonly waiting: ReadonlyArray<PendingActionView>;
  readonly reachable: boolean;
  readonly now: number;
  readonly onOpen: () => void;
}) {
  const deployer = usePendingActionsStore((state) => state.deployer);
  const loaded = usePendingActionsStore((state) => state.actions !== null);
  const loadError = usePendingActionsStore((state) => state.loadError);
  if (deployer !== true) return null;
  const problem = !reachable
    ? "Codeitoris can't reach your team's backend."
    : loadError === null
      ? null
      : `Couldn't load actions to confirm: ${loadError}`;
  if (!loaded && problem !== null) {
    return (
      <p className="mt-2 border-b pb-3 text-muted-foreground text-sm">
        {problem} Actions to confirm show here once it's back.
      </p>
    );
  }
  if (waiting.length === 0) return null;
  return (
    <section aria-label="Actions to confirm" className="mt-2 flex flex-col border-b pb-2">
      <h3 className="font-medium text-muted-foreground text-xs">
        To confirm{DEPLOY_DATA_SOURCE === "sample" ? ", sample data" : ""}
      </h3>
      {problem === null ? null : (
        <p className="text-muted-foreground text-xs">{problem} This list may be out of date.</p>
      )}
      <ul className="mt-1 flex flex-col">
        {waiting.map((action) => (
          <li key={action.id}>
            <PendingActionRow action={action} now={now} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}
