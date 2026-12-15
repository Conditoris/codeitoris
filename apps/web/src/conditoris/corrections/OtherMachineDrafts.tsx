/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView } from "@conditoris/client/board";

import { cn } from "~/lib/utils";

/** The person's sessions on other machines that hold a review draft. */
export function draftsElsewhere(
  sessions: ReadonlyArray<AgentSessionView>,
  localSessionIds: ReadonlySet<string>,
): ReadonlyArray<AgentSessionView> {
  return sessions.filter(
    (session) =>
      session.mine &&
      session.review != null &&
      session.review.corrections > 0 &&
      !localSessionIds.has(session.id),
  );
}

const titleOf = (session: AgentSessionView) =>
  session.summary?.trim() || session.workingDirectory?.split(/[\\/]/).at(-1) || "Untitled session";

/** Review drafts started on another machine, which can be finished and sent from this one. */
export function OtherMachineDrafts({
  sessions,
  selectedId,
  onOpen,
}: {
  readonly sessions: ReadonlyArray<AgentSessionView>;
  readonly selectedId: string | null;
  readonly onOpen: (session: AgentSessionView) => void;
}) {
  if (sessions.length === 0) return null;
  return (
    <section
      aria-label="Review drafts from your other machines"
      className="flex min-h-0 w-72 shrink-0 flex-col overflow-y-auto py-2"
    >
      <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">
        Review drafts from your other machines
      </h2>
      <ul>
        {sessions.map((session) => {
          const count = session.review?.corrections ?? 0;
          return (
            <li key={session.id}>
              <button
                type="button"
                aria-current={session.id === selectedId ? "true" : undefined}
                className={cn(
                  "flex w-full flex-col px-3 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  session.id === selectedId && "bg-accent",
                )}
                onClick={() => onOpen(session)}
              >
                <span className="truncate text-sm">{titleOf(session)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {count === 1 ? "1 correction" : `${count} corrections`} on {session.device}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
