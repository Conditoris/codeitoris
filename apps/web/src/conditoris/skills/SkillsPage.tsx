/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ProposalSummaryView, SkillDiskView, SkillView } from "@conditoris/client/memory";
import { useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

import { codeitorisApi } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { LoadProblem } from "../ConditorisPageShell";
import {
  KnowledgeEmpty,
  KnowledgeGroup,
  KnowledgeLayout,
  KnowledgeRow,
  KnowledgeTab,
  type KnowledgeView,
} from "../knowledge/KnowledgeLayout";
import {
  holds,
  holdsAnywhere,
  loadMemberAccess,
  skillProject,
  skillScopeLabel,
} from "../memberAccess";
import { type BackendData, useBackendData } from "../useBackendData";
import { ProposalForm, type ProposalFormMode } from "./ProposalForm";
import { ProposalPanel } from "./ProposalPanel";
import { loadSkillPanel, SkillPanel } from "./SkillPanel";
import {
  groupSkills,
  matchesSearch,
  type SkillGroups,
  tallyLabel,
  usedLabel,
} from "./skillPresentation";
import { skillsApi } from "./skillsApi";

const loadPage = () =>
  Promise.all([loadMemberAccess(), skillsApi.list(), skillsApi.proposals("open")]).then(
    ([member, skills, open]) => ({ ...member, skills, open }),
  );

// Not part of loadPage: the check runs git on this machine, so it runs on mount and on request.
const loadDisk = () => codeitorisApi.skillDisk();

type PageData = Awaited<ReturnType<typeof loadPage>>;

type View = "in-use" | "proposals" | "retired";

type Selection =
  | { readonly kind: "skill"; readonly id: string }
  | { readonly kind: "proposal"; readonly id: string }
  | { readonly kind: "form"; readonly mode: ProposalFormMode };

const EMPTY: Record<View, string> = {
  "in-use": "Agents propose skills when they see the same workflow twice.",
  proposals: "No skill or change waits for votes right now.",
  retired: "No skill was retired yet.",
};

function proposalNote(summary: ProposalSummaryView) {
  const what =
    summary.kind === "new" ? "New skill" : summary.kind === "retire" ? "Retire it" : "A change";
  const tally = summary.tally == null ? "" : ` · ${tallyLabel(summary.tally)} up-votes`;
  return `${what} · ${skillScopeLabel(summary.scope)}${tally}`;
}

function viewsOf(groups: SkillGroups): ReadonlyArray<KnowledgeView<View>> {
  return [
    {
      value: "in-use",
      label: "In use",
      count: groups.active.length + groups.suspended.length,
      about: "Step-by-step instructions agents follow for common jobs.",
    },
    {
      value: "proposals",
      label: "Proposals",
      count: groups.waitingOnYou.length + groups.open.length,
      about: "New skills and changes. Agents get them once enough people vote for them.",
    },
    {
      value: "retired",
      label: "Retired",
      count: groups.retired.length,
      about: "Agents no longer get these.",
    },
  ];
}

/** What a view shows before anything is picked: its first row. */
function firstOf(view: View, groups: SkillGroups): Selection | null {
  if (view === "proposals") {
    const proposal = groups.waitingOnYou[0] ?? groups.open[0];
    return proposal === undefined ? null : { kind: "proposal", id: proposal.id };
  }
  const skill = view === "retired" ? groups.retired[0] : (groups.active[0] ?? groups.suspended[0]);
  return skill === undefined ? null : { kind: "skill", id: skill.id };
}

function PanelLoading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

function SkillPane({
  id,
  data,
  disk,
  onSelect,
  onChanged,
}: {
  readonly id: string;
  readonly data: PageData;
  readonly disk: {
    readonly state: BackendData<ReadonlyArray<SkillDiskView>>;
    readonly reload: () => Promise<void>;
  };
  readonly onSelect: (selection: Selection) => void;
  readonly onChanged: () => void;
}) {
  const { state, reload } = useBackendData(id, loadSkillPanel);
  if (state.kind === "loading") return <PanelLoading />;
  if (state.kind === "failed") {
    return <LoadProblem state={state} what="this skill" onRetry={() => void reload()} />;
  }
  const skill = state.data.detail.skill;
  return (
    <SkillPanel
      data={state.data}
      access={data.access}
      disk={disk.state}
      onRecheckDisk={() => void disk.reload()}
      onOpenProposal={(proposalId) => onSelect({ kind: "proposal", id: proposalId })}
      onProposeChange={() =>
        onSelect({ kind: "form", mode: { kind: "edit", skill, body: state.data.detail.body } })
      }
      onProposeRetire={() => onSelect({ kind: "form", mode: { kind: "retire", skill } })}
      onChanged={() => {
        void reload();
        onChanged();
      }}
    />
  );
}

function ProposalPane({
  id,
  data,
  memberId,
  onSelect,
  onChanged,
}: {
  readonly id: string;
  readonly data: PageData;
  readonly memberId: string | null;
  readonly onSelect: (selection: Selection) => void;
  readonly onChanged: () => void;
}) {
  const { state, reload } = useBackendData(id, skillsApi.proposal);
  if (state.kind === "loading") return <PanelLoading />;
  if (state.kind === "failed") {
    return <LoadProblem state={state} what="this proposal" onRetry={() => void reload()} />;
  }
  return (
    <ProposalPanel
      proposal={state.data}
      access={data.access}
      memberId={memberId}
      onChanged={() => {
        void reload();
        onChanged();
      }}
      onRevise={() => onSelect({ kind: "form", mode: { kind: "revise", proposal: state.data } })}
    />
  );
}

function Skills({
  data,
  reload,
  openSkill,
}: {
  readonly data: PageData;
  readonly reload: () => void;
  readonly openSkill: string | null;
}) {
  const memberId = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const disk = useBackendData(null, loadDisk);
  const canVote = (proposal: ProposalSummaryView) =>
    holds(data.access, "develop", skillProject(data.access, proposal.scope));
  const groups = groupSkills(data.skills, data.open, canVote);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(() => {
    if (openSkill !== null) {
      return groups.retired.some((skill) => skill.id === openSkill) ? "retired" : "in-use";
    }
    return groups.waitingOnYou.length > 0 ? "proposals" : "in-use";
  });
  const [chosen, setChosen] = useState<Selection | null>(
    openSkill === null ? null : { kind: "skill", id: openSkill },
  );
  const shown = groupSkills(
    data.skills.filter((skill) => matchesSearch(skill, query)),
    data.open.filter((proposal) => matchesSearch(proposal, query)),
    canVote,
  );
  const selection = chosen ?? firstOf(view, shown);

  // A proposal opened from a skill shows its row too, in the view that lists it.
  const select = (next: Selection) => {
    setChosen(next);
    if (next.kind === "proposal" && data.open.some((proposal) => proposal.id === next.id)) {
      setView("proposals");
    }
  };

  const proposalRow = (proposal: ProposalSummaryView) => (
    <KnowledgeRow
      key={proposal.id}
      title={proposal.name}
      text={proposal.description}
      note={proposalNote(proposal)}
      selected={selection?.kind === "proposal" && selection.id === proposal.id}
      onSelect={() => select({ kind: "proposal", id: proposal.id })}
    />
  );
  const skillRow = (skill: SkillView) => (
    <KnowledgeRow
      key={skill.id}
      title={skill.name}
      text={skill.description}
      note={
        skill.suspension == null
          ? `${skillScopeLabel(skill.scope)} · ${usedLabel(skill.useCount)}`
          : `Stopped by ${skill.suspension.memberName}`
      }
      badge={skill.suspension == null ? null : <Badge variant="warning">Stopped</Badge>}
      selected={selection?.kind === "skill" && selection.id === skill.id}
      onSelect={() => select({ kind: "skill", id: skill.id })}
    />
  );

  const list = (): ReactNode => {
    if (firstOf(view, shown) === null) {
      return query.trim() === "" ? (
        <KnowledgeEmpty title="Nothing here" description={EMPTY[view]} />
      ) : (
        <KnowledgeEmpty title="No skill matches" description="Try fewer words, or another list." />
      );
    }
    switch (view) {
      case "in-use":
        return (
          <>
            <KnowledgeGroup title="Agents use these" count={shown.active.length}>
              {shown.active.map(skillRow)}
            </KnowledgeGroup>
            <KnowledgeGroup title="Stopped for now" count={shown.suspended.length}>
              {shown.suspended.map(skillRow)}
            </KnowledgeGroup>
          </>
        );
      case "proposals":
        return (
          <>
            <KnowledgeGroup
              title="Waiting for your vote"
              count={shown.waitingOnYou.length}
              attention
            >
              {shown.waitingOnYou.map(proposalRow)}
            </KnowledgeGroup>
            <KnowledgeGroup title="Waiting for others" count={shown.open.length}>
              {shown.open.map(proposalRow)}
            </KnowledgeGroup>
          </>
        );
      case "retired":
        return (
          <KnowledgeGroup title="Retired" count={shown.retired.length}>
            {shown.retired.map(skillRow)}
          </KnowledgeGroup>
        );
    }
  };

  const detail = (): ReactNode => {
    switch (selection?.kind) {
      case "skill":
        return (
          <SkillPane
            key={selection.id}
            id={selection.id}
            data={data}
            disk={disk}
            onSelect={select}
            onChanged={reload}
          />
        );
      case "proposal":
        return (
          <ProposalPane
            key={selection.id}
            id={selection.id}
            data={data}
            memberId={memberId}
            onSelect={select}
            onChanged={reload}
          />
        );
      case "form":
        return (
          <ProposalForm
            mode={selection.mode}
            access={data.access}
            networks={data.networks}
            onFiled={(proposal) => {
              reload();
              setChosen({ kind: "proposal", id: proposal.summary.id });
              setView("proposals");
            }}
            onCancel={() => setChosen(null)}
          />
        );
      default:
        return null;
    }
  };

  return (
    <KnowledgeLayout
      what="skills"
      query={query}
      onQuery={setQuery}
      action={
        holdsAnywhere(data.access, "develop") ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setChosen({ kind: "form", mode: { kind: "new" } })}
          >
            Propose a skill
          </Button>
        ) : null
      }
      views={viewsOf(groups)}
      view={view}
      onView={(next) => {
        setView(next);
        // A half-written proposal stays open while its author looks around.
        if (chosen?.kind !== "form") setChosen(null);
      }}
      list={list()}
      open={chosen !== null}
      onBack={() => setChosen(null)}
      detail={detail()}
      detailLabel="Selected skill"
    />
  );
}

/** The Knowledge page's Skills tab: shared skills, open proposals with their votes, and sync state. */
export function SkillsPage() {
  const { state, reload } = useBackendData(null, loadPage);
  // Not strict, so the page renders under a test router that has no skills route.
  const openSkill = useSearch({ strict: false }).skill ?? null;
  return (
    <KnowledgeTab area="skills" what="skills" state={state} onRetry={() => void reload()}>
      {(data) => (
        <Skills
          key={openSkill ?? ""}
          data={data}
          reload={() => void reload()}
          openSkill={openSkill}
        />
      )}
    </KnowledgeTab>
  );
}
