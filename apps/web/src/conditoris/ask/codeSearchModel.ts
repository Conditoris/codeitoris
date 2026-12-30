/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AskAnswerView } from "@conditoris/client/ask";
import type { ProjectView } from "@conditoris/client/memory";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
  ScopedThreadRef,
} from "@t3tools/contracts";

import type { Destination, RouteStep, RouteTarget } from "../routing/routeModel";

/** How far looking for an answer in the code has got. */
export type CodeSearch =
  | { readonly kind: "starting"; readonly step: string }
  /** The question fits no single project, so the person says which. */
  | { readonly kind: "pick-project"; readonly projects: ReadonlyArray<RouteTarget> }
  /** An agent is on it, in a chat of its own. */
  | { readonly kind: "chat"; readonly threadRef: ScopedThreadRef; readonly cwd: string }
  | { readonly kind: "failed"; readonly message: string };

/**
 * Whether the notes held the answer. A backend from before it said so left the sources empty when
 * they didn't.
 */
export const notesAnswered = (answer: AskAnswerView) =>
  answer.answered ?? answer.sources.length > 0;

/** What the agent is asked. It sees the question first, so the chat's title comes from it. */
export const codeSearchPrompt = (question: string) =>
  `${question}\n\nI asked this in the Codeitoris search bar. Find the answer in the code. Reply with a short answer first, a few sentences at most, and link the files it comes from. Only change code if I asked for a change.`;

type SearchPlace =
  | { readonly kind: "go"; readonly to: Destination }
  | { readonly kind: "pick-project"; readonly projects: ReadonlyArray<RouteTarget> }
  | { readonly kind: "refuse"; readonly message: string };

/**
 * Where to look. It never joins a task: a question must not put a second agent in a worktree that
 * already has one at work. A project the person picked wins over where routing would go.
 */
export function searchPlace(
  step: RouteStep | null,
  picked: string | null,
  servers: ReadonlyArray<ProjectView>,
): SearchPlace {
  const all = servers.map(({ slug, displayName }) => ({ slug, displayName }));
  if (step?.kind === "refuse") return step;
  const routed = step?.kind === "go" ? step.to : step?.kind === "offer-join" ? step.own : null;
  if (picked !== null) {
    const project = all.find((candidate) => candidate.slug === picked);
    if (project === undefined) {
      return { kind: "refuse", message: "Your account can't see that project." };
    }
    const candidates = step?.kind === "choose" ? step.candidates : routed === null ? [] : [routed];
    const repos = candidates.find((candidate) => candidate.project.slug === picked)?.repos ?? [];
    return { kind: "go", to: { project, repos, taskId: null } };
  }
  if (routed !== null) return { kind: "go", to: { ...routed, taskId: null } };
  if (step?.kind === "choose") {
    return { kind: "pick-project", projects: step.candidates.map(({ project }) => project) };
  }
  return all.length === 0
    ? { kind: "refuse", message: "You can't see any project to look in." }
    : { kind: "pick-project", projects: all };
}

export interface CodeAnswer {
  readonly state: "working" | "needs-you" | "done" | "stopped";
  /** What the agent last said, or null before it has said anything. */
  readonly text: string | null;
  readonly streaming: boolean;
}

type AgentText = Extract<OrchestrationV2TurnItem, { readonly type: "assistant_message" }>;

/** What the agent's chat says so far. Null projection: the chat hasn't reached this window yet. */
export function codeAnswer(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "turnItems"> | null,
  shell: Pick<EnvironmentThreadShell, "hasPendingApprovals" | "hasPendingUserInput"> | null,
): CodeAnswer {
  const said = projection?.turnItems.findLast(
    (item): item is AgentText => item.type === "assistant_message" && item.text.trim() !== "",
  );
  const answer = { text: said?.text ?? null, streaming: said?.streaming ?? false };
  if (shell?.hasPendingApprovals || shell?.hasPendingUserInput) {
    return { ...answer, state: "needs-you" };
  }
  switch (projection?.runs.at(-1)?.status) {
    case "completed":
      return { ...answer, state: "done" };
    case "failed":
    case "interrupted":
    case "cancelled":
    case "rolled_back":
      return { ...answer, state: "stopped" };
    default:
      return { ...answer, state: "working" };
  }
}
