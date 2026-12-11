/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { StartListView, TicketView } from "@conditoris/client/tickets";
import { useSearch } from "@tanstack/react-router";
import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { cn } from "~/lib/utils";

import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { setupApi } from "../setup/setupApi";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { TicketDetail } from "./TicketDetail";
import { ticketsApi } from "./ticketsApi";
import { matchesSearch, priorityLabel, startListNotice } from "./ticketsModel";

type ListFilter = "mine" | "all";

const HEADINGS: Record<ListFilter, { readonly title: string; readonly description: string }> = {
  mine: {
    title: "Your tickets",
    description:
      "Linear tickets assigned to you that haven't started. Pick one to start a session on its branch.",
  },
  all: {
    title: "All open tickets",
    description:
      "Every open Linear ticket in the networks you can see, whoever it's assigned to. Pick one to start a session on its branch.",
  },
};

function emptyList(filter: ListFilter, searching: boolean, mineUnknown: boolean) {
  if (searching) {
    return { title: "No ticket matches", description: "Try fewer words, or the other list." };
  }
  if (filter === "all") {
    return {
      title: "No open tickets",
      description: "The networks you can see have no open tickets in Linear.",
    };
  }
  return mineUnknown
    ? {
        title: "Your tickets aren't known yet",
        description:
          "Codeitoris can't tell which tickets are assigned to you. The note above says why.",
      }
    : {
        title: "Nothing waiting for you",
        description: "No ticket assigned to you is in Triage, Backlog or Todo.",
      };
}

const loadPage = () =>
  Promise.all([ticketsApi.mine(), ticketsApi.all()]).then(([mine, all]) => ({ mine, all }));

function Notice({ list, onRetry }: { readonly list: StartListView; readonly onRetry: () => void }) {
  const [now] = useState(() => Date.now());
  const action = useAction<"link">();
  const notice = startListNotice(list, now);
  if (notice === null) return null;
  const Icon = notice.tone === "warning" ? TriangleAlertIcon : InfoIcon;
  const linkLinear = () => void action.run("link", () => setupApi.openAccountLinks("linear"));
  return (
    <div className="flex items-start gap-3 border-b pb-4" role="status">
      <Icon
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-4 shrink-0",
          notice.tone === "warning" ? "text-warning-foreground" : "text-info-foreground",
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium text-sm">{notice.title}</span>
        <span className="text-muted-foreground text-sm">{notice.description}</span>
        {action.errorFor("link") === null ? null : (
          <span role="alert" className="text-destructive-foreground text-xs">
            {action.errorFor("link")}
          </span>
        )}
      </div>
      {notice.action === "link-linear" ? (
        <Button size="sm" variant="outline" disabled={action.pending !== null} onClick={linkLinear}>
          {action.pending === "link" ? <Spinner /> : null}
          Link Linear
        </Button>
      ) : notice.action === "retry" ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Check again
        </Button>
      ) : null}
    </div>
  );
}

function TicketRow({
  ticket,
  selected,
  showState,
  startable,
  onSelect,
}: {
  readonly ticket: TicketView;
  readonly selected: boolean;
  readonly showState: boolean;
  /** The get-started list offers a Start button on each row. */
  readonly startable: boolean;
  readonly onSelect: () => void;
}) {
  const facts = [ticket.network, showState ? ticket.state : null, priorityLabel(ticket.priority)];
  return (
    <li
      className={cn(
        "-mx-2.5 flex items-center gap-2 rounded-lg pe-2.5 hover:bg-accent",
        selected && "bg-accent",
      )}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className="grid min-w-0 flex-1 cursor-pointer grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-x-3 rounded-lg py-2.5 ps-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="text-muted-foreground text-xs tabular-nums">{ticket.key}</span>
        <span className="flex min-w-0 flex-col">
          <span className="text-foreground text-sm">{ticket.title}</span>
          <span className="text-muted-foreground text-xs">
            {facts.filter((fact): fact is string => fact != null).join(" · ")}
          </span>
        </span>
      </button>
      {startable ? (
        <Button
          size="xs"
          variant="outline"
          aria-label={`Start a session on ${ticket.key}`}
          onClick={onSelect}
        >
          Start
        </Button>
      ) : null}
    </li>
  );
}

function Tickets({
  data,
  initialKey,
  reload,
}: {
  readonly data: Awaited<ReturnType<typeof loadPage>>;
  readonly initialKey: string | null;
  readonly reload: () => void;
}) {
  const [pickedFilter, setPickedFilter] = useState<ListFilter | null>(null);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey);
  const mineUnknown = data.mine.state !== "ready" && data.mine.tickets.length === 0;
  const filter = pickedFilter ?? (mineUnknown ? "all" : "mine");
  const list = filter === "mine" ? data.mine.tickets : data.all;
  const shown = list.filter((ticket) => matchesSearch(ticket, query));
  const searching = query.trim() !== "";
  const nothingToList = mineUnknown && data.all.length === 0;
  const empty = emptyList(filter, searching, mineUnknown);

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer width="wide" className="gap-6">
          <div className="flex flex-col gap-1">
            <h2 className="font-semibold text-xl">{HEADINGS[filter].title}</h2>
            <p className="text-muted-foreground text-sm">{HEADINGS[filter].description}</p>
          </div>

          <Notice list={data.mine} onRetry={reload} />

          {nothingToList ? null : (
            <section aria-labelledby="ticket-list" className="flex flex-col gap-2">
              <h3 id="ticket-list" className="sr-only">
                Tickets
              </h3>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ToggleGroup
                  aria-label="Show"
                  value={[filter]}
                  onValueChange={(next) => {
                    const value = next[0];
                    if (value !== undefined) setPickedFilter(value as ListFilter);
                  }}
                >
                  <ToggleGroupItem value="mine">
                    {mineUnknown
                      ? "Assigned to you"
                      : `Assigned to you · ${data.mine.tickets.length}`}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="all">All open · {data.all.length}</ToggleGroupItem>
                </ToggleGroup>
                <Input
                  aria-label="Search tickets"
                  type="search"
                  placeholder="Search tickets"
                  className="w-56"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {shown.length === 0 ? (
                <Empty size="compact" className="min-h-40">
                  <EmptyHeader>
                    <EmptyTitle>{empty.title}</EmptyTitle>
                    <EmptyDescription>{empty.description}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ul aria-label={filter === "mine" ? "Assigned to you" : "All open tickets"}>
                  {shown.map((ticket) => (
                    <TicketRow
                      key={ticket.key}
                      ticket={ticket}
                      selected={ticket.key === selectedKey}
                      showState={filter === "all"}
                      startable={filter === "mine"}
                      onSelect={() => setSelectedKey(ticket.key)}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}
        </WorkspacePageContainer>
      </ScrollArea>
      {selectedKey === null ? null : (
        <TicketDetail
          key={selectedKey}
          ticketKey={selectedKey}
          onStarted={reload}
          onClose={() => setSelectedKey(null)}
        />
      )}
    </div>
  );
}

/** The Tickets page: the member's Linear tickets, each one start away from a session. */
export function TicketsPage() {
  const { state, reload } = useBackendData(null, loadPage);
  const linked = useSearch({ strict: false }).ticket ?? null;
  return (
    <ConditorisPageShell area="tickets" title="Tickets">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <LoadProblem state={state} what="tickets" onRetry={() => void reload()} />
            </div>
          )}
          <Tickets
            key={linked ?? ""}
            data={state.data}
            initialKey={linked}
            reload={() => void reload()}
          />
        </>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="wide">
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <LoadProblem state={state} what="tickets" onRetry={() => void reload()} />
            )}
          </WorkspacePageContainer>
        </ScrollArea>
      )}
    </ConditorisPageShell>
  );
}
