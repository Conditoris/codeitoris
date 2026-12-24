/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { LearningView, ProjectUsageView } from "@conditoris/client/memory";
import { useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

import {
  KnowledgeEmpty,
  KnowledgeGroup,
  KnowledgeLayout,
  KnowledgeRow,
  KnowledgeTab,
  type KnowledgeView,
} from "../knowledge/KnowledgeLayout";
import { loadMemberAccess } from "../memberAccess";
import { useBackendData } from "../useBackendData";
import { LearningDetail } from "./LearningDetail";
import {
  authorLabel,
  groupByScope,
  matchesSearch,
  PRIORITY_SHORT,
  usesLabel,
} from "./learningPresentation";
import { LIST_LIMIT, learningsApi } from "./learningsApi";
import { scopeChoices } from "./learningScope";
import { RecordLearningPanel } from "./RecordLearningPanel";
import { SuggestionPanel } from "./SuggestionPanel";
import { TidyUpList } from "./TidyUpList";

type View = "team" | "review" | "yours" | "archive";

type Selection =
  | { readonly kind: "learning"; readonly id: string }
  | { readonly kind: "suggestion"; readonly id: string }
  | { readonly kind: "record" };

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

const countLabel = (...lists: ReadonlyArray<ReadonlyArray<LearningView>>) => {
  const total = lists.reduce((sum, list) => sum + list.length, 0);
  return lists.some(isCapped) ? `${total}+` : total;
};

const openSuggestions = (data: PageData) =>
  data.suggestions?.on === true ? data.suggestions.view.suggestions : [];

function viewsOf(data: PageData): ReadonlyArray<KnowledgeView<View>> {
  return [
    {
      value: "team",
      label: "Team",
      count: countLabel(data.live),
      about: "What agents and members wrote down. Sessions working in the same place read it.",
    },
    {
      value: "review",
      label: "To review",
      count: data.waiting.length + openSuggestions(data).length,
      about: "Learnings that want a second opinion, and ones that overlap or look stale.",
    },
    {
      value: "yours",
      label: "Yours",
      count: data.personal.length + data.live.filter((learning) => learning.mine).length,
      about: "What you recorded, for yourself or for the team.",
    },
    {
      value: "archive",
      label: "Archive",
      count: countLabel(data.vetoed, data.superseded),
      about: "Vetoed or replaced. Agents no longer read these.",
    },
  ];
}

const EMPTY: Record<View, string> = {
  team: "Agents record learnings from their sessions, and members record them here.",
  review: "Nothing waits for a second look.",
  yours: "You haven't recorded a learning yet.",
  archive: "No learning was vetoed or replaced yet.",
};

function CappedNote() {
  return (
    <p className="px-2.5 text-muted-foreground text-xs">
      Showing the newest {LIST_LIMIT}. Older ones are not loaded, so search does not reach them.
    </p>
  );
}

function MemoryCost({ usage }: { readonly usage: ReadonlyArray<ProjectUsageView> }) {
  const measured = usage.filter((project) => project.sessions > 0);
  if (measured.length === 0) return null;
  return (
    <section aria-labelledby="memory-cost" className="flex flex-col gap-1 px-2.5">
      <h3 id="memory-cost" className="font-semibold text-muted-foreground text-xs">
        What reading them costs
      </h3>
      <ul className="flex flex-col gap-0.5 text-muted-foreground text-xs">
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
  const [view, setView] = useState<View>("team");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<Selection | null>(
    initialId === null ? null : { kind: "learning", id: initialId },
  );
  const openLearning = (id: string) => setSelection({ kind: "learning", id });
  const close = () => setSelection(null);
  const matching = (learnings: ReadonlyArray<LearningView>) =>
    learnings.filter((learning) => matchesSearch(learning, query));

  const row = (learning: LearningView, withScope: boolean) => (
    <KnowledgeRow
      key={learning.id}
      title={learning.text}
      note={[
        ...(withScope ? [learning.scope.label] : []),
        learning.secondLook.askingYou === true
          ? `${authorLabel(learning)} asks you first`
          : authorLabel(learning),
        usesLabel(learning.useCount),
      ].join(" · ")}
      badge={
        learning.status === "live" && learning.priority === 1 ? (
          <Badge variant="secondary">{PRIORITY_SHORT[1]}</Badge>
        ) : null
      }
      selected={selection?.kind === "learning" && selection.id === learning.id}
      onSelect={() => openLearning(learning.id)}
    />
  );
  const group = (title: string, learnings: ReadonlyArray<LearningView>, attention = false) => (
    <KnowledgeGroup title={title} count={learnings.length} attention={attention}>
      {learnings.map((learning) => row(learning, true))}
    </KnowledgeGroup>
  );
  const emptyUnless = (count: number) =>
    count > 0 ? null : query.trim() === "" ? (
      <KnowledgeEmpty title="Nothing here" description={EMPTY[view]} />
    ) : (
      <KnowledgeEmpty title="No learning matches" description="Try fewer words, or another list." />
    );

  const list = (): ReactNode => {
    switch (view) {
      case "team": {
        const live = matching(data.live);
        return (
          <>
            {isCapped(data.live) ? <CappedNote /> : null}
            {emptyUnless(live.length)}
            {groupByScope(live).map((scope) => (
              <KnowledgeGroup key={scope.key} title={scope.label} count={scope.learnings.length}>
                {scope.learnings.map((learning) => row(learning, false))}
              </KnowledgeGroup>
            ))}
          </>
        );
      }
      case "review": {
        const waiting = matching(data.waiting);
        const suggestions = openSuggestions(data).filter((suggestion) =>
          suggestion.learnings.some((learning) => matchesSearch(learning, query)),
        );
        return (
          <>
            {emptyUnless(waiting.length + suggestions.length)}
            {group("Needs a second look", waiting, true)}
            <TidyUpList
              suggestions={data.suggestions}
              shown={suggestions}
              access={data.access}
              selectedId={selection?.kind === "suggestion" ? selection.id : null}
              onSelect={(id) => setSelection({ kind: "suggestion", id })}
              onChanged={reload}
            />
            <MemoryCost usage={data.usage} />
          </>
        );
      }
      case "yours": {
        const personal = matching(data.personal);
        const shared = matching(data.live).filter((learning) => learning.mine);
        return (
          <>
            {emptyUnless(personal.length + shared.length)}
            {group("Only you see these", personal)}
            {group("Shared with the team", shared)}
          </>
        );
      }
      case "archive": {
        const vetoed = matching(data.vetoed);
        const superseded = matching(data.superseded);
        return (
          <>
            {isCapped(data.vetoed) || isCapped(data.superseded) ? <CappedNote /> : null}
            {emptyUnless(vetoed.length + superseded.length)}
            {group("Vetoed", vetoed)}
            {group("Replaced by a newer one", superseded)}
          </>
        );
      }
    }
  };

  const picked =
    selection?.kind === "suggestion"
      ? openSuggestions(data).find((suggestion) => suggestion.id === selection.id)
      : undefined;
  const detail = (): ReactNode => {
    if (selection?.kind === "record") {
      return (
        <RecordLearningPanel
          choices={data.recordChoices}
          onRecorded={reload}
          onOpen={openLearning}
          onClose={close}
        />
      );
    }
    if (selection?.kind === "learning") {
      return (
        <LearningDetail
          key={selection.id}
          id={selection.id}
          access={data.access}
          moveChoices={data.moveChoices}
          onChanged={reload}
          onOpen={openLearning}
          onClose={close}
        />
      );
    }
    if (picked !== undefined) {
      return (
        <SuggestionPanel
          key={picked.id}
          suggestion={picked}
          access={data.access}
          onOpen={openLearning}
          onDecided={() => {
            close();
            reload();
          }}
        />
      );
    }
    return (
      <KnowledgeEmpty
        title="Pick one to read it in full"
        description="You can see where it came from, change when agents read it, or veto it if it's wrong."
      />
    );
  };

  return (
    <KnowledgeLayout
      what="learnings"
      query={query}
      onQuery={setQuery}
      action={
        data.recordChoices.levels.length === 0 ? null : (
          <Button size="sm" variant="outline" onClick={() => setSelection({ kind: "record" })}>
            Record a learning
          </Button>
        )
      }
      views={viewsOf(data)}
      view={view}
      onView={(next) => {
        setView(next);
        // A half-written learning stays open while its author looks around.
        if (selection?.kind !== "record") close();
      }}
      list={list()}
      open={selection !== null && (selection.kind !== "suggestion" || picked !== undefined)}
      onBack={close}
      detail={detail()}
      detailLabel="Selected learning"
    />
  );
}

/** The Knowledge page's Learnings tab: what the team's agents learned, with vetoes and priorities. */
export function LearningsPage() {
  const { state, reload } = useBackendData(null, loadPage);
  const linked = useSearch({ strict: false }).learning ?? null;
  return (
    <KnowledgeTab area="learnings" what="learnings" state={state} onRetry={() => void reload()}>
      {(data) => (
        <Learnings key={linked ?? ""} data={data} initialId={linked} reload={() => void reload()} />
      )}
    </KnowledgeTab>
  );
}
