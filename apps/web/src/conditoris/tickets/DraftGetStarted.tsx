/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { StartListState } from "@conditoris/client/tickets";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import type { DraftId } from "~/composerDraftStore";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { RouteChoice } from "../routing/RouteChoice";
import { useRoutingStore } from "../routing/routingStore";
import { useBackendData } from "../useBackendData";
import { ticketsApi } from "./ticketsApi";

const SHOWN = 3;
const loadMine = () => ticketsApi.mine();

function OneLiner({ children }: { readonly children: ReactNode }) {
  return <p className="text-muted-foreground text-xs">{children}</p>;
}

const toTickets = (
  <Link to="/tickets" className="font-medium text-foreground underline-offset-4 hover:underline">
    Tickets
  </Link>
);

/** One line for a list that cannot show tickets, or that shows ones that may be old. */
function listLine(listState: StartListState): ReactNode {
  switch (listState) {
    case "ready":
      return null;
    case "not-linked":
      return (
        <>
          Link Linear to see tickets assigned to you here.{" "}
          <Link
            to="/setup"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Finish setting up
          </Link>
        </>
      );
    case "not-connected":
      return "Linear isn't connected to Codeitoris yet, so there are no tickets to start from.";
    case "links-unavailable":
      return "Codeitoris can't tell who you are in Linear yet, so it can't list your tickets.";
    case "not-synced":
      return "Still reading Linear. Your tickets show up here in a minute.";
    case "unreachable":
      return <>Linear isn't answering, so these may be out of date. See {toTickets}.</>;
  }
}

function GetStartedList() {
  const { state } = useBackendData(null, loadMine);
  if (state.kind === "loading") return null;
  if (state.kind === "failed") {
    return <OneLiner>Couldn't load your tickets. See {toTickets}.</OneLiner>;
  }
  const { state: listState, tickets } = state.data;
  const line = listLine(listState);
  if (tickets.length === 0) {
    return (
      <OneLiner>
        {line ?? <>Nothing in Backlog, Todo or Triage is assigned to you. See {toTickets}.</>}
      </OneLiner>
    );
  }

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
      {line === null ? null : <OneLiner>{line}</OneLiner>}
    </section>
  );
}

/**
 * Under a new chat's composer: what routing asks while a send waits, else the get-started list of
 * the member's assigned tickets that have not started. Start opens the ticket on the Tickets page,
 * where the repositories and branch are picked.
 */
export function DraftGetStarted({ draftId }: { readonly draftId: DraftId | null }) {
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const phase = useRoutingStore((state) => (draftId === null ? undefined : state.phases[draftId]));
  if (!signedIn) return null;
  return draftId !== null && phase !== undefined ? (
    <RouteChoice draftId={draftId} phase={phase} />
  ) : (
    <GetStartedList />
  );
}
