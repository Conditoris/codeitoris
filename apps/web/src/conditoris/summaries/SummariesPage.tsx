/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { SummaryList, SummaryRowView } from "@conditoris/client/summaries";
import { Link, useNavigate } from "@tanstack/react-router";

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows } from "../ConditorisPageShell";
import { describeAge } from "../connectionPresentation";
import { useVisibleInterval } from "../devservers/useVisibleInterval";
import { useBackendData } from "../useBackendData";
import { CopyLinkButton } from "./CopyLinkButton";
import { SummariesProblem } from "./SummariesProblem";
import { summariesApi } from "./summariesApi";
import { expiryLine, isSummaryList, LIST_EMPTY, LIST_LABELS } from "./summaryModel";

// Reads the list again so new summaries show up and an unreachable backend recovers on its own.
const LIST_POLL_MS = 30_000;

const LISTS: ReadonlyArray<SummaryList> = ["recent", "mine", "shared"];

function SummaryRow({ row, now }: { readonly row: SummaryRowView; readonly now: number }) {
  const expiry = expiryLine(row.expiresAt, now);
  return (
    <li className="-mx-2.5 flex items-center gap-4 rounded-lg px-2.5 py-2.5 hover:bg-accent">
      <Link
        to="/summaries/$summaryId"
        params={{ summaryId: row.id }}
        className="flex min-w-0 flex-1 flex-col rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="break-words text-foreground text-sm">{row.topic}</span>
        <span className="text-muted-foreground text-xs">
          {row.mine ? "You" : row.author} · {describeAge(row.createdAt, now)}
          {expiry === null ? "" : ` · ${expiry}`}
        </span>
      </Link>
      <CopyLinkButton link={row.link} topic={row.topic} size="xs" />
    </li>
  );
}

function SummaryRows({ list }: { readonly list: SummaryList }) {
  const now = useNow();
  const { state, reload } = useBackendData(list, summariesApi.list);
  useVisibleInterval(() => void reload(), LIST_POLL_MS);
  if (state.kind === "loading") return <LoadingRows />;
  if (state.kind === "failed") {
    return <SummariesProblem state={state} what="summaries" onRetry={() => void reload()} />;
  }
  const empty = LIST_EMPTY[list];
  return (
    <div className="flex flex-col gap-3">
      <SummariesProblem state={state} what="summaries" onRetry={() => void reload()} />
      {state.data.length === 0 ? (
        <Empty size="compact" className="min-h-40">
          <EmptyHeader>
            <EmptyTitle>{empty.title}</EmptyTitle>
            <EmptyDescription>{empty.description}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul aria-label={`${LIST_LABELS[list]} summaries`}>
          {state.data.map((row) => (
            <SummaryRow key={row.id} row={row} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** The Summaries page: the smart summary links you made, opened, and the team's recent ones. */
export function SummariesPage({ list }: { readonly list: SummaryList }) {
  const navigate = useNavigate();
  return (
    <ConditorisPageShell area="summaries" title="Summaries">
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer className="gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="font-semibold text-xl">Smart summary links</h2>
            <p className="text-muted-foreground text-sm">
              An agent's overview of everything about one topic, as a link anyone on the team can
              open. Each person sees only what their own access allows.
            </p>
          </div>
          <ToggleGroup
            aria-label="Show"
            value={[list]}
            onValueChange={(next) => {
              const value = next[0];
              if (isSummaryList(value))
                void navigate({ to: "/summaries", search: { list: value } });
            }}
          >
            {LISTS.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {LIST_LABELS[value]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <SummaryRows key={list} list={list} />
        </WorkspacePageContainer>
      </ScrollArea>
    </ConditorisPageShell>
  );
}
