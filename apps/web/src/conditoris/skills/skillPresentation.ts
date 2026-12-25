/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  ProposalSummaryView,
  SkillDiskView,
  SkillView,
  TallyView,
} from "@conditoris/client/memory";

import { skillScopeLabel } from "../memberAccess";

export type DiffLine =
  | { readonly kind: "hunk"; readonly text: string }
  | {
      readonly kind: "add" | "remove" | "same";
      readonly text: string;
      readonly oldLine: number | null;
      readonly newLine: number | null;
    };

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Reads the backend's unified diff into lines with their numbers in the old and new text. */
export function diffLines(unified: string): ReadonlyArray<DiffLine> {
  const lines: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const raw of unified.replace(/\n$/, "").split("\n")) {
    // "\ No newline at end of file" describes the line before it and is not a line itself.
    if (raw === "" || raw.startsWith("\\")) continue;
    const hunk = HUNK.exec(raw);
    if (hunk !== null) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      lines.push({ kind: "hunk", text: raw });
      continue;
    }
    const text = raw.slice(1);
    switch (raw[0]) {
      case "+":
        lines.push({ kind: "add", text, oldLine: null, newLine: newLine++ });
        break;
      case "-":
        lines.push({ kind: "remove", text, oldLine: oldLine++, newLine: null });
        break;
      default:
        lines.push({ kind: "same", text, oldLine: oldLine++, newLine: newLine++ });
    }
  }
  return lines;
}

export function diffCounts(lines: ReadonlyArray<DiffLine>) {
  return {
    added: lines.filter((line) => line.kind === "add").length,
    removed: lines.filter((line) => line.kind === "remove").length,
  };
}

export function proposalHeading(summary: ProposalSummaryView): string {
  switch (summary.kind) {
    case "new":
      return "A new skill";
    case "edit":
      return "A change to a skill in use";
    case "retire":
      return "Retiring a skill";
    default:
      return "A proposal";
  }
}

export function proposerLabel(summary: ProposalSummaryView): string {
  if (summary.seed) return "the seed data";
  return summary.byAgent ? `${summary.authorName}'s agent` : summary.authorName;
}

export function tallyLabel(tally: TallyView): string {
  return `${Math.max(0, tally.net)} of ${tally.threshold}`;
}

export const COMMAND_KIND_LABEL: Record<string, string> = {
  command: "Runs a command",
  url: "Opens a link",
  pipe_to_shell: "Pipes a download into a shell",
};

/**
 * Who may revise or withdraw: the proposer, or for a seed proposal anyone with `develop` in its
 * scope, as the backend allows. Without the author's id there is no telling, so nobody is offered it.
 */
export function canRewrite(
  summary: ProposalSummaryView,
  memberId: string | null,
  canDevelop: boolean,
): boolean {
  if (summary.state !== "open") return false;
  if (summary.seed) return canDevelop;
  return memberId !== null && summary.authorId != null && summary.authorId === memberId;
}

/** Whether every word of the query is in the name, description or scope. */
export function matchesSearch(
  item: { readonly name: string; readonly description: string; readonly scope: string },
  query: string,
): boolean {
  const text = `${item.name} ${item.description} ${skillScopeLabel(item.scope)}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export interface SkillGroups {
  readonly waitingOnYou: ReadonlyArray<ProposalSummaryView>;
  readonly open: ReadonlyArray<ProposalSummaryView>;
  readonly active: ReadonlyArray<SkillView>;
  readonly suspended: ReadonlyArray<SkillView>;
  readonly retired: ReadonlyArray<SkillView>;
}

/**
 * Open proposals the member can vote on and has not voted on yet come first. Then the other open
 * ones, then skills by status. A suspended skill is still `active`, with its suspension set. A
 * backend that does not send `myVote` yet leaves every proposal under open.
 */
export function groupSkills(
  skills: ReadonlyArray<SkillView>,
  openProposals: ReadonlyArray<ProposalSummaryView>,
  canVote: (proposal: ProposalSummaryView) => boolean,
): SkillGroups {
  const waitingOnYou = openProposals.filter(
    (proposal) => "myVote" in proposal && proposal.myVote == null && canVote(proposal),
  );
  const byName = (left: SkillView, right: SkillView) => left.name.localeCompare(right.name);
  return {
    waitingOnYou,
    open: openProposals.filter((proposal) => !waitingOnYou.includes(proposal)),
    active: skills
      .filter((skill) => skill.status === "active" && skill.suspension == null)
      .toSorted(byName),
    suspended: skills
      .filter((skill) => skill.status === "active" && skill.suspension != null)
      .toSorted(byName),
    retired: skills.filter((skill) => skill.status === "retired").toSorted(byName),
  };
}

export type DiskSummary =
  | { readonly kind: "unknown" }
  | { readonly kind: "not-yours" }
  | { readonly kind: "no-checkout" }
  | { readonly kind: "files"; readonly files: SkillDiskView["files"] };

/**
 * Where a skill stands on this machine. A skill missing from the disk list does not reach this
 * member's sessions: the backend syncs only skills in scopes where they hold `develop`.
 */
export function diskSummary(
  skill: SkillView,
  disk: ReadonlyArray<SkillDiskView> | null,
): DiskSummary {
  if (disk === null) return { kind: "unknown" };
  const entry = disk.find((candidate) => candidate.id === skill.id);
  if (entry === undefined) return { kind: "not-yours" };
  if (entry.files.length === 0) return { kind: "no-checkout" };
  return { kind: "files", files: entry.files };
}

export function usedLabel(useCount: number): string {
  if (useCount === 0) return "not used yet";
  return useCount === 1 ? "used once" : `used ${useCount.toLocaleString()} times`;
}
