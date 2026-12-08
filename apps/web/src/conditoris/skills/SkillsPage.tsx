/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ProposalSummaryView, SkillDiskView, SkillView } from "@conditoris/client/memory";
import { useSearch } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Skeleton } from "~/components/ui/skeleton";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { cn } from "~/lib/utils";

import { codeitorisApi } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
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
import { groupSkills, tallyLabel, usedLabel } from "./skillPresentation";
import { skillsApi } from "./skillsApi";

const loadPage = () =>
  Promise.all([loadMemberAccess(), skillsApi.list(), skillsApi.proposals("open")]).then(
    ([member, skills, open]) => ({ ...member, skills, open }),
  );

// Not part of loadPage: the check runs git on this machine, so it runs on mount and on request.
const loadDisk = () => codeitorisApi.skillDisk();

type PageData = Awaited<ReturnType<typeof loadPage>>;

type Selection =
  | { readonly kind: "skill"; readonly id: string }
  | { readonly kind: "proposal"; readonly id: string }
  | { readonly kind: "form"; readonly mode: ProposalFormMode };

function ListRow({
  selected,
  title,
  note,
  onSelect,
}: {
  readonly selected: boolean;
  readonly title: string;
  readonly note: string;
  readonly onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex w-full cursor-pointer flex-col rounded-lg px-2 py-2 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          selected && "bg-accent",
        )}
      >
        <span className="font-medium text-sm">{title}</span>
        <span className="text-muted-foreground text-xs">{note}</span>
      </button>
    </li>
  );
}

function Group({
  title,
  count,
  attention = false,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly attention?: boolean;
  readonly children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section className="flex flex-col gap-0.5">
      <h3 className="flex items-center gap-2 px-2 pb-1 font-semibold text-sm">
        {title}
        {attention ? (
          <Badge variant="warning">{count}</Badge>
        ) : (
          <span className="font-normal text-muted-foreground">{count}</span>
        )}
      </h3>
      <ul className="flex flex-col gap-px">{children}</ul>
    </section>
  );
}

function proposalNote(summary: ProposalSummaryView) {
  const what = summary.kind === "new" ? "New" : summary.kind === "retire" ? "Retire" : "A change";
  const tally = summary.tally == null ? "" : ` · ${tallyLabel(summary.tally)}`;
  return `${what} · ${skillScopeLabel(summary.scope)}${tally}`;
}

function skillNote(skill: SkillView) {
  if (skill.suspension != null) return `Stopped by ${skill.suspension.memberName}`;
  return `${skillScopeLabel(skill.scope)} · ${usedLabel(skill.useCount)}`;
}

function SkillList({
  data,
  selection,
  canVote,
  onSelect,
}: {
  readonly data: PageData;
  readonly selection: Selection | null;
  readonly canVote: (proposal: ProposalSummaryView) => boolean;
  readonly onSelect: (selection: Selection) => void;
}) {
  const groups = groupSkills(data.skills, data.open, canVote);
  const isSelected = (kind: "skill" | "proposal", id: string) =>
    selection?.kind === kind && selection.id === id;
  const proposalRow = (proposal: ProposalSummaryView) => (
    <ListRow
      key={proposal.id}
      selected={isSelected("proposal", proposal.id)}
      title={proposal.name}
      note={proposalNote(proposal)}
      onSelect={() => onSelect({ kind: "proposal", id: proposal.id })}
    />
  );
  const skillRow = (skill: SkillView) => (
    <ListRow
      key={skill.id}
      selected={isSelected("skill", skill.id)}
      title={skill.name}
      note={skillNote(skill)}
      onSelect={() => onSelect({ kind: "skill", id: skill.id })}
    />
  );
  return (
    <div className="flex flex-col gap-5">
      <Group title="Waiting for your vote" count={groups.waitingOnYou.length} attention>
        {groups.waitingOnYou.map(proposalRow)}
      </Group>
      <Group title="Open proposals" count={groups.open.length}>
        {groups.open.map(proposalRow)}
      </Group>
      <Group title="In use" count={groups.active.length}>
        {groups.active.map(skillRow)}
      </Group>
      <Group title="Stopped" count={groups.suspended.length}>
        {groups.suspended.map(skillRow)}
      </Group>
      <Group title="Retired" count={groups.retired.length}>
        {groups.retired.map(skillRow)}
      </Group>
    </div>
  );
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

function defaultSelection(data: PageData, canVote: (proposal: ProposalSummaryView) => boolean) {
  const groups = groupSkills(data.skills, data.open, canVote);
  const proposal = groups.waitingOnYou[0] ?? groups.open[0];
  if (proposal !== undefined) return { kind: "proposal", id: proposal.id } as const;
  const skill = groups.active[0] ?? data.skills[0];
  return skill === undefined ? null : ({ kind: "skill", id: skill.id } as const);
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
  const [selection, setChosen] = useState<Selection | null>(() =>
    openSkill === null ? defaultSelection(data, canVote) : { kind: "skill", id: openSkill },
  );
  const canPropose = holdsAnywhere(data.access, "develop");

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="flex min-h-0 shrink-0 flex-col border-b md:w-80 md:border-r md:border-b-0">
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-5 px-3 pt-6 pb-10">
            <div className="flex flex-col gap-1 px-2">
              <h2 className="font-semibold text-xl">Skills</h2>
              <p className="text-muted-foreground text-sm">
                Step-by-step instructions agents follow for common jobs. A new skill or a change
                needs up-votes from people before agents get it.
              </p>
              {canPropose ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 self-start"
                  onClick={() => setChosen({ kind: "form", mode: { kind: "new" } })}
                >
                  Propose a skill
                </Button>
              ) : null}
            </div>
            {data.skills.length === 0 && data.open.length === 0 ? (
              <Empty size="compact" className="min-h-40">
                <EmptyHeader>
                  <EmptyTitle>No skills yet</EmptyTitle>
                  <EmptyDescription>
                    Agents propose skills when they see the same workflow twice.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <SkillList data={data} selection={selection} canVote={canVote} onSelect={setChosen} />
            )}
          </div>
        </ScrollArea>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer width="wide">
          {selection === null ? null : selection.kind === "skill" ? (
            <SkillPane
              key={selection.id}
              id={selection.id}
              data={data}
              disk={disk}
              onSelect={setChosen}
              onChanged={reload}
            />
          ) : selection.kind === "proposal" ? (
            <ProposalPane
              key={selection.id}
              id={selection.id}
              data={data}
              memberId={memberId}
              onSelect={setChosen}
              onChanged={reload}
            />
          ) : (
            <ProposalForm
              mode={selection.mode}
              access={data.access}
              networks={data.networks}
              onFiled={(proposal) => {
                reload();
                setChosen({ kind: "proposal", id: proposal.summary.id });
              }}
              onCancel={() => setChosen(defaultSelection(data, canVote))}
            />
          )}
        </WorkspacePageContainer>
      </ScrollArea>
    </div>
  );
}

/** The Skills page: shared skills, open proposals with their votes, and sync state. */
export function SkillsPage() {
  const { state, reload } = useBackendData(null, loadPage);
  // Not strict, so the page renders under a test router that has no skills route.
  const openSkill = useSearch({ strict: false }).skill ?? null;
  return (
    <ConditorisPageShell area="skills" title="Skills">
      {state.kind === "loaded" ? (
        <>
          {state.staleBecause === null ? null : (
            <div className="px-5 pt-4 sm:px-6">
              <LoadProblem state={state} what="skills" onRetry={() => void reload()} />
            </div>
          )}
          <Skills
            key={openSkill ?? ""}
            data={state.data}
            reload={() => void reload()}
            openSkill={openSkill}
          />
        </>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <WorkspacePageContainer width="wide">
            {state.kind === "loading" ? (
              <LoadingRows />
            ) : (
              <LoadProblem state={state} what="skills" onRetry={() => void reload()} />
            )}
          </WorkspacePageContainer>
        </ScrollArea>
      )}
    </ConditorisPageShell>
  );
}
