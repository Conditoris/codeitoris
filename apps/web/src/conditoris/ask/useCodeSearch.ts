import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import { useEffect } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { m } from "~/i18n/messages";
import { newMessageId, newThreadId } from "~/lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "~/providerInstances";
import { readProjects } from "~/state/entities";
import { readEnvironment, readEnvironmentProviders } from "~/state/environments";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "~/types";
import { ensureWorktreeLayoutApproved } from "~/worktreeLayoutApproval";
import { readWorktreeBaseBranch } from "~/worktreeRepositoryChoiceStore";

import { codeitorisApi } from "../codeitorisApi";
import { loadCatalogProjects } from "../memberAccess";
import { routeApi } from "../routing/routeApi";
import { type Destination, placeOnMachine, routeStep } from "../routing/routeModel";
import { useServerProjectSetup } from "../serverProjects/useServerProjectSetup";
import { messageOf } from "../useBackendData";
import { type CodeSearchRun, registerCodeSearch } from "./askStore";
import { codeSearchPrompt, searchPlace } from "./codeSearchModel";

/** The model a new chat in the project would start on, moved off one that has hit its limit. */
function newChatSettings(project: EnvironmentProject) {
  const settings = readEnvironment(project.environmentId)?.serverConfig?.settings;
  if (settings === undefined) throw new Error("This machine's server isn't connected.");
  const providers = readEnvironmentProviders(project.environmentId) ?? [];
  const resolved = resolveProjectSettings(settings, project.id, project).settings;
  const { selection } = resolveNewThreadModelSelection({
    defaultSelection:
      resolved.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(providers, settings, project.id),
    fallbackSelection: settings.fallbackModelSelection,
    providers,
    settings,
    projectId: project.id,
    now: Date.now(),
  });
  if (selection === null) throw new Error("No agent is ready to look. Set one up in Settings.");
  return {
    selection,
    runtimeMode: resolved.defaultRuntimeMode,
    startFromOrigin: resolved.newWorktreesStartFromOrigin,
  };
}

/**
 * Lets the ask bar look for an answer in the code: it finds the project, sets it up on this machine
 * if needed, and starts an agent there in new worktrees, as a chat of its own. Mounted once.
 */
export function useCodeSearch() {
  const setup = useServerProjectSetup();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });

  const place = async (to: Destination, report: (step: string) => void) => {
    const servers = await loadCatalogProjects();
    const find = async () =>
      placeOnMachine(to, {
        servers,
        projects: readProjects(),
        folderRepos: await codeitorisApi.folderRepos().catch(() => []),
        taskThreads: [],
        serverProjectsRoot: setup?.root ?? null,
      });
    let placement = await find();
    if (placement.kind === "needs-setup") {
      const { server, repos } = placement;
      if (setup === null) throw new Error(`${server.displayName} isn't set up on this machine.`);
      report(`Setting up ${server.displayName}`);
      await setup.setUp(server, repos, report);
      placement = await find();
    }
    if (placement.kind === "ready") return placement;
    throw new Error(
      placement.kind === "unknown"
        ? `Your account can't work in ${placement.name}.`
        : `Setup finished, but ${placement.server.displayName} doesn't list every repository this needs yet. Try again in a moment.`,
    );
  };

  const run: CodeSearchRun = async (question, picked, report) => {
    const starting = (step: string) => report({ kind: "starting", step });
    starting("Finding where to look");
    const [servers, view] = await Promise.all([
      loadCatalogProjects(),
      routeApi.route({ prompt: question, project: picked }).catch(() => null),
    ]);
    const found = searchPlace(view === null ? null : routeStep(view), picked, servers);
    if (found.kind === "pick-project") return report(found);
    if (found.kind === "refuse") throw new Error(found.message);

    const { project, repositories } = await place(found.to, starting);
    const { environmentId } = project;
    const { selection, runtimeMode, startFromOrigin } = newChatSettings(project);
    const approval = await ensureWorktreeLayoutApproved({
      environmentId,
      projectId: project.id,
      projectTitle: project.title,
    });
    if (approval.status === "cancelled") throw new Error("You didn't approve the project's setup.");
    if (approval.status === "blocked") throw new Error(approval.message);

    const threadId = newThreadId();
    const title = deriveThreadTitleSeed({ text: question, attachments: [] });
    const createdAt = new Date().toISOString();
    report({
      kind: "chat",
      threadRef: scopeThreadRef(environmentId, threadId),
      cwd: project.workspaceRoot,
    });
    const started = await startTurn({
      environmentId,
      input: {
        threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: codeSearchPrompt(question),
          attachments: [],
        },
        modelSelection: selection,
        titleSeed: title,
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        bootstrap: {
          createThread: {
            projectId: project.id,
            title,
            modelSelection: selection,
            runtimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
          prepareWorktree: {
            projectCwd: project.workspaceRoot,
            // Server projects are plain folders: HEAD starts each repository on its default branch.
            baseBranch: readWorktreeBaseBranch(project) || "HEAD",
            ...(startFromOrigin ? { startFromOrigin: true } : {}),
            ...(repositories === null
              ? {}
              : { repositories: repositories.map((path) => ({ path })) }),
          },
          runSetupScript: true,
        },
        createdAt,
      },
    });
    if (started._tag === "Failure") {
      throw new Error(
        thrownErrorMessage(squashAtomCommandFailure(started), m) ?? "The agent could not start.",
      );
    }
  };

  const search = useStableCallback((...[question, picked, report]: Parameters<CodeSearchRun>) =>
    run(question, picked, report).catch((error: unknown) =>
      report({ kind: "failed", message: messageOf(error) }),
    ),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the ask store, which lives outside React, the way to start an agent while the app is up.
  useEffect(() => registerCodeSearch(search), [search]);
}
