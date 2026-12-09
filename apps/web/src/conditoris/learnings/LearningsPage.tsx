/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningView, ProjectUsageView } from "@conditoris/client/memory";
import { useSearch } from "@tanstack/react-router";
import { useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Spinner } from "~/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { cn } from "~/lib/utils";

import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { loadMemberAccess } from "../memberAccess";
import { useAction } from "../useAction";
import { useBackendData } from "../useBackendData";
import { LearningDetail } from "./LearningDetail";
import { scopeChoices } from "./learningScope";
import { RecordLearningPanel } from "./RecordLearningPanel";
import { SuggestionsSection } from "./SuggestionsSection";
import { LIST_LIMIT, learningsApi } from "./learningsApi";
import { authorLabel, matchesSearch, PRIORITY_SHORT, usesLabel } from "./learningPresentation";

type ListFilter = "team" | "mine" | "vetoed" | "superseded";

const loadPage = () =>
  Promise.all([
    loadMemberAccess(),
    learningsApi.list("live"),
    learningsApi.list("vetoed"),
    learningsApi.list("superseded"),
    learningsApi.personal(),
    learningsApi.secondLook(),
    learningsApi.usage().catch((): ReadonlyArray<ProjectUsageView> => []),
    learningsApi.suggestions().catch(() => null),
  ]).then(([member, live, vetoed, superseded, personal, waiting, usage, suggestions]) => ({
    access: member.access,
    recordChoices: scopeChoices(member.access, member.networks, member.projects, true),
    moveChoices: scopeChoices(member.access, member.networks, member.projects, false),
    live,
    vetoed,
    superseded,
    personal,
    waiting,
    usage,
    suggestions,
  }));

type PageData = Awaited<ReturnType<typeof loadPage>>;

const isCapped = (list: ReadonlyArray<LearningView>) => list.length >= LIST_LIMIT;
const countLabel = (list: ReadonlyArray<LearningView>) =>
  isCapped(list) ? `${LIST_LIMIT}+` : String(list.length);

function listFor(data: PageData, filter: ListFilter): ReadonlyArray<LearningView> {
  switch (filter) {
    case "team":
      return data.live;
    case "mine":
      return data.live.filter((learning) => learning.mine);
    case "vetoed":
      return data.vetoed;
    case "superseded":
      return data.superseded;
  }
}

function LearningRow({
  learning,
  selected,
  onSelect,
}: {
  readonly learning: LearningView;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "-mx-2.5 grid w-[calc(100%+1.25rem)] cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 rounded-lg px-2.5 py-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:grid-cols-[minmax(0,1fr)_8rem_5rem]",
          selected && "bg-accent",
        )}
      >
        <span className="flex min-w-0 flex-col">
          <span className="text-foreground text-sm">{learning.text}</span>
          <span className="text-muted-foreground text-xs">
            {learning.scope.label} · {authorLabel(learning)}
          </span>
        </span>
        <span className="hidden text-muted-foreground text-xs sm:block">
          {PRIORITY_SHORT[learning.priority] ?? `Priority ${learning.priority}`}
        </span>
        <span className="text-right text-muted-foreground text-xs">
          {usesLabel(learning.useCount)}
        </span>
      </button>
    </li>
  );
}

function SecondLookRow({
  learning,
  onOpen,
  onConfirmed,
}: {
  readonly learning: LearningView;
  readonly onOpen: () => void;
  readonly onConfirmed: () => void;
}) {
  const action = useAction<"confirm">();
  const pending = action.pending === "confirm";
  const error = action.errorFor("confirm");
  const confirm = () =>
    void action
      .run("confirm", () => learningsApi.confirm(learning.id))
      .then((result) => {
        if (result !== null) onConfirmed();
      });
  return (
    <li className="flex flex-col gap-1 border-t py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm">{learning.text}</span>
          <span className="text-muted-foreground text-xs">
            {learning.scope.label} · from {authorLabel(learning)}
            {learning.secondLook.askingYou === true ? " · asking you first" : ""}
          </span>
        </div>
        <div className="flex gap-1.5">
          {learning.mine ? null : (
            <Button size="sm" variant="outline" disabled={pending} onClick={confirm}>
              {pending ? <Spinner /> : null}
              Looks right
            </Button>
          )}
          <Button size="sm" variant="ghost-muted" onClick={onOpen}>
            {learning.mine ? "Open" : "It's wrong"}
          </Button>
        </div>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-xs">
          {error}
        </p>
      )}
    </li>
  );
}

function UsageSummary({ usage }: { readonly usage: ReadonlyArray<ProjectUsageView> }) {
  const measured = usage.filter((project) => project.sessions > 0);
  if (measured.length === 0) return null;
  return (
    <section aria-labelledby="memory-cost" className="flex flex-col gap-1 border-t pt-4">
      <h3 id="memory-cost" className="font-semibold text-sm">
        Memory cost
      </h3>
      <ul className="flex flex-col gap-0.5 text-muted-foreground text-sm">
        {measured.map((project) => (
          <li key={project.project}>
            {project.project}: about {Math.round(project.team).toLocaleString()} tokens per session,
            over {project.sessions.toLocaleString()}{" "}
            {project.sessions === 1 ? "session" : "sessions"}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Learnings({
  data,
  initialId,
  reload,
}: {
  readonly data: PageData;
  readonly initialId: string | null;
  readonly reload: () => void;
}) {
  const [filter, setFilter] = useState<ListFilter>("team");
  const [query, setQuery] = useState("");
  const [selectedId, setSelected] = useState<string | null>(initialId);
  const [recording, setRecording] = useState(false);
  const setSelectedId = (id: string | null) => {
    setRecording(false);
    setSelected(id);
  };
  const shown = listFor(data, filter).filter((learning) => matchesSearch(learning, query));
  const personal = data.personal.filter((learning) => matchesSearch(learning, query));
  const mineCount = data.live.filter((learning) => learning.mine).length;
  const openSuggestions =
    data.suggestions?.on === true ? data.suggestions.view.suggestions.length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer width="wide" className="gap-7">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold text-xl">What the agents have learned</h2>
              {data.recordChoices.levels.length === 0 ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelected(null);
                    setRecording(true);
                  }}
                >
                  Record a learning
                </Button>
              )}
            </div>
            <p className="text-muted-foreground text-sm">
              Agents write these down as they work, and sessions working in the same place read
              them. Anyone who can see a learning can veto it.
            </p>
            {openSuggestions === 0 ? null : (
              <a href="#tidy-up" className="self-start text-sm underline-offset-4 hover:underline">
                {openSuggestions === 1
                  ? "1 tidy-up suggestion"
                  : `${openSuggestions} tidy-up suggestions`}
              </a>
            )}
          </div>

          {data.waiting.length === 0 ? null : (
            <section aria-labelledby="second-look" className="flex flex-col">
              <h3 id="second-look" className="flex items-center gap-2 font-semibold text-base">
                Needs a second look
                <Badge variant="warning">{data.waiting.length}</Badge>
              </h3>
              <p className="mb-1.5 text-muted-foreground text-sm">
                These reach every network, so someone other than the author checks them. They are in
                use already.
              </p>
              <ul className="border-b">
                {data.waiting.map((learning) => (
                  <SecondLookRow
                    key={learning.id}
                    learning={learning}
                    onOpen={() => setSelectedId(learning.id)}
                    onConfirmed={reload}
                  />
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="team-learnings" className="flex flex-col gap-2">
            <h3 id="team-learnings" className="sr-only">
              Team learnings
            </h3>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ToggleGroup
                aria-label="Show"
                value={[filter]}
                onValueChange={(next) => {
                  const value = next[0];
                  if (value !== undefined) setFilter(value as ListFilter);
                }}
              >
                <ToggleGroupItem value="team">Team · {countLabel(data.live)}</ToggleGroupItem>
                <ToggleGroupItem value="mine">Only mine · {mineCount}</ToggleGroupItem>
                <ToggleGroupItem value="vetoed">Vetoed · {countLabel(data.vetoed)}</ToggleGroupItem>
                <ToggleGroupItem value="superseded">
                  Replaced · {countLabel(data.superseded)}
                </ToggleGroupItem>
              </ToggleGroup>
              <Input
                aria-label="Search learnings"
                type="search"
                placeholder="Search learnings"
                className="w-56"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {isCapped(
              filter === "vetoed"
                ? data.vetoed
                : filter === "superseded"
                  ? data.superseded
                  : data.live,
            ) ? (
              <p className="text-muted-foreground text-sm">
                Showing the newest {LIST_LIMIT}. Older ones are not loaded, so search does not reach
                them.
              </p>
            ) : null}
            {shown.length === 0 ? (
              <Empty size="compact" className="min-h-40">
                <EmptyHeader>
                  <EmptyTitle>
                    {query.trim() === "" ? "Nothing here yet" : "No learning matches"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {query.trim() === ""
                      ? "Agents record learnings from their sessions, and members record them here."
                      : "Try fewer words, or another list."}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul aria-label="Learnings">
                {shown.map((learning) => (
                  <LearningRow
                    key={learning.id}
                    learning={learning}
                    selected={learning.id === selectedId}
                    onSelect={() => setSelectedId(learning.id)}
                  />
                ))}
              </ul>
            )}
          </section>

          <SuggestionsSection
            suggestions={data.suggestions}
            access={data.access}
            onOpen={setSelectedId}
            onChanged={reload}
          />

          {personal.length === 0 ? null : (
            <section aria-labelledby="personal" className="flex flex-col gap-1">
              <h3 id="personal" className="font-semibold text-base">
                Only you see these
              </h3>
              <p className="text-muted-foreground text-sm">
                How you like to work. They reach your own sessions and never post anywhere.
              </p>
              <ul aria-label="Your personal learnings">
                {personal.map((learning) => (
                  <LearningRow
                    key={learning.id}
                    learning={learning}
                    selected={learning.id === selectedId}
                    onSelect={() => setSelectedId(learning.id)}
                  />
                ))}
              </ul>
            </section>
          )}

          <UsageSummary usage={data.usage} />
        </WorkspacePageContainer>
      </ScrollArea>
      {recording ? (
        <RecordLearningPanel
          choices={data.recordChoices}
          onRecorded={reload}
          onOpen={setSelectedId}
          onClose={() => setRecording(false)}
        />
      ) : selectedId === null ? null : (
        <LearningDetail
          key={selectedId}
          id={selectedId}
          access={data.access}
          moveChoices={data.moveChoices}
          onChanged={reload}
          onOpen={setSelectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

/** The Learnings page: what the team's agents have learned, with vetoes and priorities. */
export function LearningsPage() {
  const { state, reload } = useBackendData(null, loadPage);
  const linked = useSearch({ strict: false }).learning ?? null;
  return (
    <ConditorisPageShell area="learnings" title="Learnings">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <LoadProblem state={state} what="learnings" onRetry={() => void reload()} />
            </div>
          )}
          <Learnings
            key={linked ?? ""}
            data={state.data}
            initialId={linked}
            reload={() => void reload()}
          />
        </>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="wide">
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <LoadProblem state={state} what="learnings" onRetry={() => void reload()} />
            )}
          </WorkspacePageContainer>
        </ScrollArea>
      )}
    </ConditorisPageShell>
  );
}
