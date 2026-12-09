/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";

import { Button } from "~/components/ui/button";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useBackendData } from "../useBackendData";
import { ticketsApi } from "./ticketsApi";

const SHOWN = 3;
const loadMine = () => ticketsApi.mine();

function GetStartedList() {
  const { state } = useBackendData(null, loadMine);
  if (state.kind !== "loaded") return null;
  const { state: listState, tickets } = state.data;

  if (listState === "not-linked") {
    return (
      <p className="text-muted-foreground text-sm">
        Link Linear to see tickets assigned to you here.{" "}
        <Link
          to="/setup"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Finish setting up
        </Link>
      </p>
    );
  }
  if (tickets.length === 0) return null;

  return (
    <section aria-labelledby="draft-get-started" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="draft-get-started" className="font-medium text-muted-foreground text-xs">
          Assigned to you
        </h2>
        {tickets.length > SHOWN ? (
          <Link to="/tickets" className="text-muted-foreground text-xs hover:text-foreground">
            All {tickets.length}
          </Link>
        ) : null}
      </div>
      <ul className="flex flex-col">
        {tickets.slice(0, SHOWN).map((ticket) => (
          <li key={ticket.key} className="flex items-center gap-3 py-1">
            <span className="w-16 shrink-0 text-muted-foreground text-xs tabular-nums">
              {ticket.key}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm">{ticket.title}</span>
            <Button
              size="xs"
              variant="outline"
              aria-label={`Start a session on ${ticket.key}`}
              render={<Link to="/tickets" search={{ ticket: ticket.key }} />}
            >
              Start
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The get-started list under a new chat's composer: the member's assigned tickets that have not
 * started. Start opens the ticket on the Tickets page, where the repositories and branch are picked.
 */
export function DraftGetStarted() {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  return signedIn ? <GetStartedList /> : null;
}
