/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  ProposalSummaryView,
  SkillDetailView,
  SkillDiskView,
  SkillHistoryView,
} from "@conditoris/client/memory";
import { type FormEvent, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";

import { holds, type MemberAccess, skillProject, skillScopeLabel } from "../memberAccess";
import { useAction } from "../useAction";
import type { BackendData } from "../useBackendData";
import { diskSummary, proposalHeading, proposerLabel, usedLabel } from "./skillPresentation";
import { skillsApi } from "./skillsApi";

export interface SkillPanelData {
  readonly detail: SkillDetailView;
  readonly history: SkillHistoryView;
}

export const loadSkillPanel = (id: string): Promise<SkillPanelData> =>
  Promise.all([skillsApi.detail(id), skillsApi.history(id)]).then(([detail, history]) => ({
    detail,
    history,
  }));

const FILE_STATE_LABEL = {
  current: "Up to date",
  missing: "Missing",
  differs: "Differs from the approved text",
  unknown: "Could not read it",
} as const;

function OnThisMachine({
  data,
  disk,
  onRecheck,
}: {
  readonly data: SkillPanelData;
  readonly disk: BackendData<ReadonlyArray<SkillDiskView>>;
  readonly onRecheck: () => void;
}) {
  const skill = data.detail.skill;
  if (skill.status !== "active" || skill.suspension != null) return null;
  const summary = diskSummary(skill, disk.kind === "loaded" ? disk.data : null);
  return (
    <section aria-labelledby="on-disk" className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 id="on-disk" className="font-semibold text-sm">
          On this machine
        </h3>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={disk.kind === "loading"}
          onClick={onRecheck}
        >
          Check again
        </Button>
      </div>
      {disk.kind === "loading" ? (
        <p className="text-muted-foreground text-sm">Checking this machine.</p>
      ) : disk.kind === "failed" ? (
        <p className="text-muted-foreground text-sm">
          Codeitoris could not check this machine. {disk.message}
        </p>
      ) : summary.kind === "unknown" ? null : summary.kind === "not-yours" ? (
        <p className="text-muted-foreground text-sm">
          It does not reach your sessions. Skills sync where you hold develop access.
        </p>
      ) : summary.kind === "no-checkout" ? (
        <p className="text-muted-foreground text-sm">
          None of its repositories is checked out in a project on this machine.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {summary.files.map((file) => (
            <li key={file.path} className="flex flex-wrap items-center gap-2 text-sm">
              <Badge
                variant={
                  file.state === "current"
                    ? "success"
                    : file.state === "missing"
                      ? "warning"
                      : file.state === "differs"
                        ? "error"
                        : "secondary"
                }
              >
                {FILE_STATE_LABEL[file.state]}
              </Badge>
              <code className="break-all font-mono text-muted-foreground text-xs">{file.path}</code>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProposalLinks({
  title,
  proposals,
  onOpen,
}: {
  readonly title: string;
  readonly proposals: ReadonlyArray<ProposalSummaryView>;
  readonly onOpen: (id: string) => void;
}) {
  if (proposals.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-semibold text-sm">{title}</h3>
      <ul className="flex flex-col gap-1.5 text-sm">
        {proposals.map((proposal) => (
          <li key={proposal.id} className="flex flex-col">
            <button
              type="button"
              className="cursor-pointer self-start text-left underline-offset-4 hover:underline"
              onClick={() => onOpen(proposal.id)}
            >
              {proposalHeading(proposal)}, revision {proposal.revision}, by{" "}
              {proposerLabel(proposal)}
            </button>
            <span className="text-muted-foreground text-xs">
              {proposal.state}
              {(proposal.outcomeReasons ?? []).length === 0
                ? ""
                : `: ${(proposal.outcomeReasons ?? []).join(" ")}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SuspendForm({
  skillId,
  onSuspended,
}: {
  readonly skillId: string;
  readonly onSuspended: () => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const action = useAction<"suspend">();
  if (reason === null) {
    return (
      <Button size="sm" variant="ghost-destructive" onClick={() => setReason("")}>
        Stop agents using this skill
      </Button>
    );
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const done = await action.run("suspend", () => skillsApi.suspend(skillId, reason.trim()));
    if (done !== null) onSuspended();
  };
  return (
    <form className="flex w-full flex-col gap-1.5" onSubmit={(event) => void submit(event)}>
      <label htmlFor="suspend-reason" className="text-sm">
        Sessions drop it at their next sync, with no vote. Everyone it reaches is told who stopped
        it and why. Only a passed vote brings it back.
      </label>
      <div className="flex flex-wrap gap-1.5">
        <Input
          id="suspend-reason"
          required
          className="min-w-64 flex-1"
          placeholder="Why"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="destructive-outline"
          disabled={action.pending !== null || reason.trim() === ""}
        >
          {action.pending === "suspend" ? <Spinner /> : null}
          Stop it now
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setReason(null)}>
          Cancel
        </Button>
      </div>
      {action.errorFor("suspend") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {action.errorFor("suspend")}
        </p>
      )}
    </form>
  );
}

/** One skill: its text, where it is on this machine, its history and what can be done with it. */
export function SkillPanel({
  data,
  access,
  disk,
  onRecheckDisk,
  onOpenProposal,
  onProposeChange,
  onProposeRetire,
  onChanged,
}: {
  readonly data: SkillPanelData;
  readonly access: MemberAccess;
  readonly disk: BackendData<ReadonlyArray<SkillDiskView>>;
  readonly onRecheckDisk: () => void;
  readonly onOpenProposal: (id: string) => void;
  readonly onProposeChange: () => void;
  readonly onProposeRetire: () => void;
  readonly onChanged: () => void;
}) {
  const skill = data.detail.skill;
  const canDevelop = holds(access, "develop", skillProject(access, skill.scope));
  const active = skill.status === "active";
  const suspended = skill.suspension != null;
  const closed = data.history.proposals.filter((proposal) => proposal.state !== "open");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-muted-foreground text-xs">
          {skillScopeLabel(skill.scope)} · version {skill.version} · {usedLabel(skill.useCount)}
        </span>
        <h2 className="font-semibold text-xl">{skill.name}</h2>
        <p className="text-foreground/90 text-sm">{skill.description}</p>
        {active && !suspended ? (
          <p className="text-muted-foreground text-sm">
            Type <code className="font-mono text-foreground">/{skill.name}</code> in a session, or
            agents pick it up on their own.
          </p>
        ) : null}
      </div>

      {skill.suspension == null ? null : (
        <p className="text-sm">
          <Badge variant="warning">Stopped</Badge> {skill.suspension.memberName}:{" "}
          <span className="text-muted-foreground">{skill.suspension.reason}</span>
        </p>
      )}
      {skill.status === "retired" ? (
        <p className="text-sm">
          <Badge variant="secondary">Retired</Badge>{" "}
          <span className="text-muted-foreground">Agents no longer get it.</span>
        </p>
      ) : null}

      <OnThisMachine data={data} disk={disk} onRecheck={onRecheckDisk} />

      <ProposalLinks
        title="Open proposals"
        proposals={data.detail.openProposals}
        onOpen={onOpenProposal}
      />

      <section aria-labelledby="skill-text" className="flex flex-col gap-2">
        <h3 id="skill-text" className="font-semibold text-sm">
          Instructions
        </h3>
        <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl border bg-card p-3 font-mono text-xs leading-relaxed">
          {data.detail.body}
        </pre>
      </section>

      <section aria-labelledby="versions" className="flex flex-col gap-1.5">
        <h3 id="versions" className="font-semibold text-sm">
          Versions
        </h3>
        <ul className="flex flex-col gap-1 text-sm">
          {data.history.versions.toReversed().map((version) => (
            <li key={version.number}>
              Version {version.number}, by {version.authorName},{" "}
              {new Date(version.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </li>
          ))}
        </ul>
      </section>

      <ProposalLinks title="Earlier proposals" proposals={closed} onOpen={onOpenProposal} />

      {canDevelop && active ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-4">
          <Button size="sm" variant="outline" onClick={onProposeChange}>
            Propose a change
          </Button>
          <Button size="sm" variant="ghost-muted" onClick={onProposeRetire}>
            Propose retiring it
          </Button>
          {suspended ? null : <SuspendForm skillId={skill.id} onSuspended={onChanged} />}
        </div>
      ) : null}
    </div>
  );
}
