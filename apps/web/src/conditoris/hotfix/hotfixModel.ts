/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { PendingActionView } from "@conditoris/client/deploy";
import type {
  HotfixBranch,
  HotfixPull,
  HotfixRisk,
  HotfixState,
  HotfixView,
} from "@conditoris/client/hotfix";
import type { MoveStep } from "@conditoris/client/pipeline";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";

import type { ConnectionGlyph, ConnectionTone } from "../connectionPresentation";

interface Pill {
  readonly tone: ConnectionTone;
  readonly glyph: ConnectionGlyph;
  readonly label: string;
}

export const MIN_SKIP_REASON = 10;
const MAX_TITLE = 80;

/** `claims` of `acme/claims`. */
export const shortRepo = (repo: string) => repo.slice(repo.lastIndexOf("/") + 1);

/** What people call the hotfix: the fix once there is one, else the first line of what is broken. */
export function hotfixName(hotfix: HotfixView): string {
  const text = (hotfix.title ?? hotfix.broken).trim().split("\n", 1)[0]!;
  return text.length <= MAX_TITLE ? text : `${text.slice(0, MAX_TITLE).trimEnd()}...`;
}

const ENDED: ReadonlyArray<HotfixState> = ["live", "failed", "cancelled", "rolled-back"];

/**
 * Whether it still blocks another hotfix of its network: it is under way, or a deploy stopped
 * partway and part of production still runs it.
 */
export const isOpen = (hotfix: HotfixView) =>
  !ENDED.includes(hotfix.state) || (hotfix.onProduction === true && hotfix.state !== "live");

/** Whether part of production runs it while it is short of `live`. */
export const isPartlyOut = (hotfix: HotfixView) =>
  hotfix.onProduction === true && hotfix.state !== "live";

/**
 * The backend cancels only a hotfix under way that no server runs. While servers restart in
 * production, stopping halfway would leave them mixed.
 */
export const canCancel = (hotfix: HotfixView) =>
  !ENDED.includes(hotfix.state) && hotfix.state !== "deploying" && !isPartlyOut(hotfix);

/** The one to show when the window opens again: an open one first, then one not back in `dev`. */
export function hotfixToShow(hotfixes: ReadonlyArray<HotfixView>): HotfixView | null {
  return (
    hotfixes.find(isOpen) ??
    hotfixes.find((hotfix) => hotfix.state !== "cancelled" && hotfix.state !== "rolled-back") ??
    null
  );
}

export const openOn = (hotfixes: ReadonlyArray<HotfixView>, network: string | null) =>
  hotfixes.find((hotfix) => hotfix.network === network && isOpen(hotfix)) ?? null;

const PULL_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/iu;
const PULL_REF = /^([\w.-]+(?:\/[\w.-]+)?)\s*#(\d+)$/u;

/**
 * A pull request as `owner/name#46`, from that, its GitHub link or `name #46`. Null when it is none
 * of them, or when `repos` can't say whose `name` is meant.
 */
export function parsePull(text: string, repos: ReadonlyArray<string>): string | null {
  const match = PULL_URL.exec(text.trim()) ?? PULL_REF.exec(text.trim());
  if (match === null) return null;
  const [, repo, number] = match as unknown as [string, string, string];
  if (repo.includes("/")) return `${repo}#${number}`;
  const named = repos.filter((name) => shortRepo(name).toLowerCase() === repo.toLowerCase());
  return named.length === 1 ? `${named[0]}#${number}` : null;
}

export const riskPill = (risk: HotfixRisk): Pill =>
  risk.level === "risky"
    ? { tone: "warning", glyph: "attention", label: "Risky" }
    : { tone: "success", glyph: "done", label: "Low risk" };

export const approversLine = (confirmers: number) =>
  confirmers >= 2 ? "Two people have to approve this." : "You can approve this on your own.";

export function stepPill(step: MoveStep, state: HotfixState): Pill {
  switch (step.state) {
    case "waiting":
      return { tone: "neutral", glyph: "not-started", label: "Waiting" };
    case "running":
      return {
        tone: "info",
        glyph: "in-progress",
        label: state === "checking" ? "Testing" : "Restarting",
      };
    case "done":
      return { tone: "success", glyph: "done", label: "Done" };
    case "failed":
      return { tone: "error", glyph: "ended", label: "Failed" };
  }
}

export function pullPill(pull: HotfixPull): Pill {
  switch (pull.state) {
    case "open":
      return { tone: "neutral", glyph: "not-started", label: "Needs a review" };
    case "merged":
      return { tone: "success", glyph: "done", label: "Merged" };
    case "closed":
      return { tone: "error", glyph: "ended", label: "Closed" };
  }
}

/** Whether production runs some of it, so there is something to put back. */
export const canRollBack = (hotfix: HotfixView) =>
  (hotfix.state === "live" || hotfix.state === "ready" || hotfix.state === "failed") &&
  hotfix.onProduction === true;

/** An approval nobody can give any more, so the deploy has to be asked for again. */
export const approvalEnded = (action: PendingActionView) =>
  (["rejected", "expired", "stopped", "lapsed", "failed"] as ReadonlyArray<string>).includes(
    action.state,
  );

const branchLine = ({ repo, branch, base }: HotfixBranch) =>
  `- Branch \`${branch}\` in \`${repo}\`, already on GitHub. It starts at \`${base}\`, the commit production runs now.`;

const BRIEF_HEAD = "This chat is hotfix";
const BRIEF = new RegExp(`^${BRIEF_HEAD} \`([^\`]+)\``, "mu");

/** A composer prompt as people read it, with attachment chips as their labels. */
export const readablePrompt = (prompt: string) =>
  replaceComposerContextReferences(prompt, (chip) => chip.label).trim();

/** What the agent needs to work on the hotfix, added under the person's own message. */
export function hotfixPrompt(message: string, hotfix: HotfixView): string {
  const broken = readablePrompt(message).includes(hotfix.broken.trim())
    ? []
    : [`What is broken: ${hotfix.broken}`];
  const pulls = hotfix.pulls.map(
    (pull) => `- \`${pull.repo}#${pull.number}\` is already on it as a start.`,
  );
  return [
    message.trimEnd(),
    "",
    `${BRIEF_HEAD} \`${hotfix.id}\` for ${hotfix.network} production.`,
    ...broken,
    ...hotfix.branches.map(branchLine),
    ...pulls,
    "- Fetch the branch and work from it. Open the fix as a pull request into that branch, not into `dev` or `main`.",
    "- Change only what the fix needs. Everything on that branch goes to players.",
  ].join("\n");
}

/** The hotfix a message was written for, when it carries the text `hotfixPrompt` adds. */
export const briefedHotfix = (prompt: string): string | null => BRIEF.exec(prompt)?.[1] ?? null;

/** What a hotfix chat says above its composer, with the button that opens the window. */
export function chatLine(hotfix: HotfixView | null): {
  readonly pill: Pill;
  readonly text: string;
  readonly action: string | null;
  /** Whether it waits for a person to review and deploy it. */
  readonly ready: boolean;
} {
  const line = (text: string, action: string | null, ready = false) => ({
    pill: { tone: "success", glyph: "in-progress", label: "Hotfix" } as const,
    text,
    action,
    ready,
  });
  switch (hotfix?.state) {
    case undefined:
    case "cancelled":
      return line("", null);
    case "fixing":
      return line("Working from what production runs now", "Show");
    case "building":
      return line("The fix is merged and its image is building", "Show");
    case "ready":
      return line("The fix is ready", "Review and deploy", true);
    case "approval":
      return line("Waiting for approval", "Review and deploy", true);
    case "checking":
      return line("Being checked on staging", "Show progress");
    case "deploying":
      return line("Going out to players", "Show progress");
    case "live":
      return line("In production", "Show");
    case "failed":
      return line(hotfix?.attention ?? "It stopped before it finished", "Show");
    case "rolled-back":
      return line("Rolled back. Production runs what it ran before", "Show");
  }
}

const people = (count: number) => (count === 1 ? "One more person has" : "Two people have");

/** The window's heading and the line under it for a hotfix that exists. */
export function hotfixHeading(hotfix: HotfixView): {
  readonly title: string;
  readonly intro: string | null;
} {
  const named = `Hotfix: ${hotfixName(hotfix)}`;
  switch (hotfix.state) {
    case "fixing":
      return {
        title: named,
        intro: "The fix is being written. It can go out once its pull request is merged.",
      };
    case "building":
      return { title: named, intro: "The fix is merged. Its image is building." };
    case "ready":
      return {
        title: named,
        intro: isPartlyOut(hotfix)
          ? "Its last deploy stopped partway, so some servers run it. Deploy it again to finish, or roll it back."
          : null,
      };
    case "checking":
      return {
        title: "Checking the hotfix on staging",
        intro: "Nothing goes to players until someone approves it after this.",
      };
    case "approval":
      return hotfix.action?.youConfirmed === true && hotfix.action.state === "pending"
        ? {
            title: "Waiting for a second person",
            intro: `You approved. ${people(hotfix.action.waitingFor)} to approve before anything restarts.`,
          }
        : { title: named, intro: null };
    case "deploying":
      return {
        title: "Deploying the hotfix",
        intro: "It pauses itself if a server does not come back.",
      };
    case "live":
      return {
        title: "Hotfix is in production",
        intro: hotfix.back.every((pull) => pull.state === "merged")
          ? "The same fix is in main and dev too."
          : "The same fix is on its way into main and dev as pull requests. New releases wait until the dev one is merged, so they cannot undo it.",
      };
    case "failed":
      return {
        title: "The hotfix stopped",
        intro: hotfix.attention ?? "It did not finish.",
      };
    case "cancelled":
      return { title: "Hotfix cancelled", intro: "Nothing from it went to players." };
    case "rolled-back":
      return {
        title: "Hotfix rolled back",
        intro: "Its servers run what they ran before it. A new hotfix of this network can start.",
      };
  }
}
