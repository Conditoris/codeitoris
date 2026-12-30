/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { isSubagentSession } from "@conditoris/client/board";
import type { ProjectView } from "@conditoris/client/memory";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import * as Schema from "effect/Schema";
import { flushSync } from "react-dom";

import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { moveDraftToProject } from "~/lib/moveDraftToProject";
import { readProject, readProjects, readThreadShells } from "~/state/entities";

import { boardApi } from "../board/boardApi";
import { CodeitorisApiError, codeitorisApi } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { serverProjectFor } from "../serverProjects/serverProjectsModel";
import { messageOf } from "../useBackendData";
import { routeApi } from "./routeApi";
import {
  type Destination,
  type Placement,
  placeOnMachine,
  routeStep,
  type RouteStep,
  type TaskThread,
} from "./routeModel";
import { useRoutingStore } from "./routingStore";

/** What the start screen knows that routing needs, registered while it shows the draft. */
export interface RoutingContext {
  readonly servers: ReadonlyArray<ProjectView>;
  readonly serverProjectsRoot: string | null;
  readonly setUp:
    | ((
        server: ProjectView,
        repos: ReadonlyArray<string>,
        onStep: (step: string) => void,
      ) => Promise<unknown>)
    | null;
}

const isApiError = Schema.is(CodeitorisApiError);

const contexts = new Map<DraftId, () => RoutingContext>();
/** The send waiting on each draft's routing; resolving it true lets that one send go. */
const waiting = new Map<DraftId, (go: boolean) => void>();
/** Drafts routing has placed, so the send that follows goes straight through, once. */
const placed = new Set<DraftId>();
/** Drafts opened on a project their opener chose, which routing leaves where they are. */
const pinned = new Set<DraftId>();

function settle(draftId: DraftId, go: boolean) {
  const resolve = waiting.get(draftId);
  waiting.delete(draftId);
  resolve?.(go);
}

/** Stops waiting and keeps the draft as it is, with a line saying why. */
function fail(draftId: DraftId, message: string) {
  useRoutingStore.getState().setPhase(draftId, { kind: "failed", message });
  settle(draftId, false);
}

/** The backend could not say, so the app's own project picker decides. */
function ask(draftId: DraftId, error: unknown) {
  const unreachable = !isApiError(error) || error.status === 0;
  useRoutingStore.getState().setPhase(draftId, {
    kind: "ask",
    message: unreachable
      ? "Codeitoris can't reach the backend to find where this goes. Check the project and send again."
      : `Codeitoris couldn't find where this goes: ${messageOf(error)} Check the project and send again.`,
  });
  settle(draftId, false);
}

/**
 * The person's own threads on this machine whose sessions are on a task, with their worktrees. A
 * subagent's thread is not one: a new prompt goes to its parent's chat, never into it.
 */
async function taskThreadsHere(): Promise<ReadonlyArray<TaskThread<EnvironmentProject>>> {
  const status = useCodeitorisStatusStore.getState().status;
  const device =
    status?.account.state === "signed-in" ? (status.account.session?.deviceLabel ?? null) : null;
  const sessions = await boardApi.sessions().catch(() => []);
  const shells = readThreadShells();
  return sessions.flatMap((session) => {
    if (!session.mine || session.taskId == null || session.thread == null) return [];
    if (isSubagentSession(session)) return [];
    if (device !== null && session.device !== device) return [];
    const shell = shells.find((candidate) => candidate.id === session.thread);
    if (shell === undefined || shell.worktreePath === null) return [];
    const project = readProject(scopeProjectRef(shell.environmentId, shell.projectId));
    return project === null
      ? []
      : [{ taskId: session.taskId, project, worktreePath: shell.worktreePath }];
  });
}

async function placeHere(to: Destination, context: RoutingContext) {
  const [folderRepos, taskThreads] = await Promise.all([
    codeitorisApi.folderRepos().catch(() => []),
    to.taskId === null ? [] : taskThreadsHere(),
  ]);
  return placeOnMachine(to, {
    servers: context.servers,
    projects: readProjects(),
    folderRepos,
    taskThreads,
    serverProjectsRoot: context.serverProjectsRoot,
  });
}

type DraftWorkspace = Parameters<
  ReturnType<typeof useComposerDraftStore.getState>["setDraftThreadContext"]
>[1];

/**
 * Moves the draft into `project`, or leaves it in its own when null, and gives it `workspace`. False
 * once the wait has ended, because the draft was sent already or could not be moved.
 */
function moveDraft(
  draftId: DraftId,
  project: EnvironmentProject | null,
  workspace: DraftWorkspace,
): boolean {
  const session = useComposerDraftStore.getState().getDraftSession(draftId);
  if (session === null || session.promotedTo != null) {
    settle(draftId, false);
    return false;
  }
  const stays =
    project === null ||
    (session.environmentId === project.environmentId && session.projectId === project.id);
  // Committed now, so the send that resumes reads the new project and workspace.
  const moved = flushSync(() => {
    if (project !== null && !moveDraftToProject(draftId, project) && !stays) return false;
    useComposerDraftStore.getState().setDraftThreadContext(draftId, workspace);
    return true;
  });
  if (!moved) fail(draftId, `Codeitoris couldn't move this draft to ${project?.title}.`);
  return moved;
}

function release(draftId: DraftId) {
  useRoutingStore.getState().setPhase(draftId, null);
  placed.add(draftId);
  settle(draftId, true);
}

/** Sends work that touches no files from the project's own folder, cloning and preparing nothing. */
function applyWithoutCode(draftId: DraftId, to: Destination, context: RoutingContext) {
  const server = context.servers.find((candidate) => candidate.slug === to.project.slug);
  const project =
    server === undefined
      ? null
      : serverProjectFor(server, readProjects(), context.serverProjectsRoot);
  const moved = moveDraft(draftId, project, {
    envMode: "local",
    workspaceExplicit: true,
    worktreePath: null,
    worktreeRepositories: null,
  });
  if (moved) release(draftId);
}

/** Moves the draft where routing placed it, then lets its waiting send go. */
async function apply(
  draftId: DraftId,
  placement: Extract<Placement<EnvironmentProject>, { kind: "ready" }>,
) {
  const session = useComposerDraftStore.getState().getDraftSession(draftId);
  const moved = moveDraft(draftId, placement.project, {
    envMode: "worktree",
    workspaceExplicit: true,
    worktreePath: placement.worktreePath,
    worktreeRepositories: placement.repositories,
  });
  if (!moved || session === null) return;
  if (placement.taskId !== null) {
    const joined = await routeApi.joinOnOpen(session.threadId, placement.taskId).then(
      () => true,
      () => false,
    );
    if (!joined) {
      return fail(
        draftId,
        "This machine's server didn't take the task to join. Send again to retry.",
      );
    }
  }
  release(draftId);
}

/**
 * Sets up `server` for `to` without asking, since setup only writes under the server projects
 * root, then sends. A failure stays on screen with Try again; a cancel drops the result.
 */
async function setUpThenGo(draftId: DraftId, server: ProjectView, to: Destination) {
  const setUp = contexts.get(draftId)?.().setUp ?? null;
  const send = waiting.get(draftId);
  if (setUp === null || send === undefined) return;
  const current = () => waiting.get(draftId) === send;
  const show = (step: string | null, error: string | null) => {
    if (current())
      useRoutingStore.getState().setPhase(draftId, { kind: "setup", server, to, step, error });
  };
  show(`Setting up ${server.displayName}`, null);
  const done = await setUp(server, to.repos, (step) => show(step, null)).then(
    () => true,
    (error: unknown) => {
      show(null, messageOf(error));
      return false;
    },
  );
  if (done && current()) await go(draftId, to, true);
}

async function go(draftId: DraftId, to: Destination, afterSetup = false): Promise<void> {
  const context = contexts.get(draftId)?.();
  if (context === undefined) return settle(draftId, false);
  if (to.withoutCode === true) return applyWithoutCode(draftId, to, context);
  useRoutingStore.getState().setPhase(draftId, { kind: "routing" });
  const placement = await placeHere(to, context);
  switch (placement.kind) {
    case "ready":
      return apply(draftId, placement);
    case "needs-setup":
      if (context.setUp === null) {
        return fail(draftId, `${placement.server.displayName} isn't set up on this machine.`);
      }
      // Setting up again would clone into folders that are already there and fail.
      if (afterSetup) {
        return useRoutingStore.getState().setPhase(draftId, {
          kind: "setup",
          server: placement.server,
          to,
          step: null,
          error: `Setup finished, but ${placement.server.displayName} doesn't list every repository this needs yet. Try again in a moment.`,
        });
      }
      return setUpThenGo(draftId, placement.server, { ...to, repos: placement.repos });
    case "unknown":
      return fail(draftId, `Your account can't work in ${placement.name}.`);
  }
}

function follow(draftId: DraftId, step: RouteStep) {
  const store = useRoutingStore.getState();
  switch (step.kind) {
    case "go":
      return go(draftId, step.to);
    case "offer-join":
      return store.setPhase(draftId, {
        kind: "offer-join",
        task: step.task,
        join: step.join,
        own: step.own,
      });
    case "choose":
      return store.setPhase(draftId, { kind: "choose", candidates: step.candidates });
    case "refuse":
      store.setPhase(draftId, { kind: "refused", message: step.message });
      return settle(draftId, false);
    case "ask":
      return ask(draftId, null);
  }
}

async function route(draftId: DraftId, project: string | null) {
  useRoutingStore.getState().setPhase(draftId, { kind: "routing" });
  const prompt = useComposerDraftStore.getState().getComposerDraft(draftId)?.prompt ?? "";
  const view = await routeApi.route({ prompt, project }).catch((error: unknown) => {
    ask(draftId, error);
    return null;
  });
  if (view !== null) await follow(draftId, routeStep(view));
}

const run = (draftId: DraftId, work: () => Promise<unknown>) =>
  void work().catch((error: unknown) => fail(draftId, messageOf(error)));

/**
 * Null lets the composer's send go as upstream has it: not routed here, signed out, already placed,
 * or the backend failed and the person checked the project. Otherwise the send waits on the
 * promise, and only the first of several presses gets true.
 */
export function routeBeforeSend(draftId: DraftId): Promise<boolean> | null {
  if (placed.has(draftId) || pinned.has(draftId)) return null;
  const status = useCodeitorisStatusStore.getState().status;
  if (!contexts.has(draftId) || status?.account.state !== "signed-in") return null;
  if (waiting.has(draftId)) return Promise.resolve(false);
  const phase = useRoutingStore.getState().phases[draftId];
  if (phase?.kind === "ask") {
    useRoutingStore.getState().setPhase(draftId, null);
    return null;
  }
  const { promise, resolve } = Promise.withResolvers<boolean>();
  waiting.set(draftId, resolve);
  const picked = useRoutingStore.getState().picked[draftId]?.slug ?? null;
  run(draftId, () => route(draftId, picked));
  return promise;
}

/** Keeps routing off `draftId`, for a chat opened on the project it has to run in. */
export function skipRouting(draftId: DraftId) {
  pinned.add(draftId);
}

/** The start screen's answers to what routing asked. Each one ends or moves on the wait. */
export const routingChoices = {
  goTo: (draftId: DraftId, to: Destination) => run(draftId, () => go(draftId, to)),
  /** Looks again inside the picked project, for a task there; a second "can't tell" starts fresh. */
  chooseProject: (draftId: DraftId, candidate: Destination) =>
    run(draftId, async () => {
      useRoutingStore.getState().setPhase(draftId, { kind: "routing" });
      const prompt = useComposerDraftStore.getState().getComposerDraft(draftId)?.prompt ?? "";
      const view = await routeApi
        .route({ prompt, project: candidate.project.slug })
        .catch(() => null);
      const step = view === null ? null : routeStep(view);
      if (step === null || step.kind === "choose" || step.kind === "ask")
        return go(draftId, candidate);
      return follow(draftId, step);
    }),
  retrySetUp: (draftId: DraftId) =>
    run(draftId, async () => {
      const phase = useRoutingStore.getState().phases[draftId];
      if (phase?.kind === "setup") await setUpThenGo(draftId, phase.server, phase.to);
    }),
  cancel: (draftId: DraftId) => {
    useRoutingStore.getState().setPhase(draftId, null);
    settle(draftId, false);
  },
};

/**
 * Lets routing act on `draftId` while its start screen shows. Leaving the screen ends any wait
 * without sending, so the prompt stays in the draft.
 */
export function registerRouting(draftId: DraftId, context: () => RoutingContext): () => void {
  contexts.set(draftId, context);
  return () => {
    if (contexts.get(draftId) !== context) return;
    contexts.delete(draftId);
    placed.delete(draftId);
    if (waiting.has(draftId)) {
      useRoutingStore.getState().setPhase(draftId, null);
      settle(draftId, false);
    }
  };
}
