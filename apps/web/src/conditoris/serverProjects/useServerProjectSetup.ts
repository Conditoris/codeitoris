import type { ProjectView } from "@conditoris/client/memory";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import {
  type AtomCommandResult,
  createEnvironmentRpcCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { type EnvironmentId, SourceControlProviderKind, WS_METHODS } from "@t3tools/contracts";

import { connectionAtomRuntime } from "~/connection/runtime";
import { m } from "~/i18n/messages";
import { newProjectId } from "~/lib/utils";
import { readProject, readProjects, subscribeProject, waitForProject } from "~/state/entities";
import { usePrimaryEnvironment } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";

import { codeitorisApi } from "../codeitorisApi";
import { useBackendData } from "../useBackendData";
import { setUpServerProject, type SetupOps } from "./setupServerProject";

const cloneRepository = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "codeitoris:server-project:clone",
  tag: WS_METHODS.sourceControlCloneRepository,
});

const loadRoot = () => codeitorisApi.serverProjectsRoot();
const GITHUB = SourceControlProviderKind.make("github");
// Discovery runs on the server after the update; the store hears of it on the shell stream.
const RESCAN_WAIT_MS = 15_000;

function unwrap<A>(result: AtomCommandResult<A, unknown>, fallback: string): A {
  if (result._tag === "Success") return result.value;
  throw new Error(thrownErrorMessage(squashAtomCommandFailure(result), m) ?? fallback);
}

/** Resolves once the project lists every one of `paths`, or after a while regardless. */
function waitForFolders(project: EnvironmentProject, paths: ReadonlyArray<string>) {
  const ref = scopeProjectRef(project.environmentId, project.id);
  const hasAll = (current: EnvironmentProject | null) => {
    const folders = new Set((current?.trackedFolders ?? []).map((folder) => folder.path));
    return paths.every((path) => folders.has(path));
  };
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, RESCAN_WAIT_MS);
    const unsubscribe = subscribeProject(ref, (current) => {
      if (hasAll(current)) done();
    });
    if (hasAll(readProject(ref))) done();
  });
}

/**
 * Sets up server projects on this machine's own environment, and moves a single-repository
 * project into its server project. Null until that environment is connected and names the folder
 * server projects go in.
 */
export function useServerProjectSetup() {
  const environment = usePrimaryEnvironment();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    reportFailure: false,
  });
  const clone = useAtomCommand(cloneRepository, { reportFailure: false });

  const environmentId: EnvironmentId | null = environment?.environmentId ?? null;
  const worktreesSetting = environment?.serverConfig?.settings.worktreesDirectory ?? null;
  // The root follows the worktree setting, so ask again whenever it changes.
  const { state: rootState } = useBackendData(
    environmentId === null ? null : `${environmentId}\0${worktreesSetting}`,
    loadRoot,
  );
  const root = rootState.kind === "loaded" ? rootState.data : null;
  if (environmentId === null || root === null) return null;

  const update = async (
    project: EnvironmentProject,
    input: Omit<Parameters<typeof updateProject>[0]["input"], "projectId">,
  ) =>
    unwrap(
      await updateProject({ environmentId, input: { projectId: project.id, ...input } }),
      "The project could not be changed.",
    );

  const ops: SetupOps<EnvironmentProject> = {
    projects: () => readProjects().filter((project) => project.environmentId === environmentId),
    createProject: async (folder, title) => {
      const projectId = newProjectId();
      unwrap(
        await createProject({
          environmentId,
          input: {
            projectId,
            title,
            workspaceRoot: folder,
            createWorkspaceRootIfMissing: true,
            defaultModelSelection: null,
          },
        }),
        `${title} could not be added.`,
      );
      return waitForProject(scopeProjectRef(environmentId, projectId));
    },
    folderRepos: () => codeitorisApi.folderRepos(),
    track: async (project, folders) => {
      await update(project, { trackFolders: [...folders] });
    },
    clone: async (repository, destinationPath) => {
      unwrap(
        await clone({
          environmentId,
          input: { provider: GITHUB, repository, destinationPath },
        }),
        `${repository} could not be cloned.`,
      );
    },
    rescan: async (project, paths) => {
      const added = (project.trackedFolders ?? [])
        .filter((folder) => folder.discovered !== true)
        .map((folder) => ({ path: folder.path, name: folder.name }));
      // Sending the list it already has makes the server look in the folder again.
      await update(project, { trackedFolders: added });
      await waitForFolders(project, paths);
    },
  };

  return {
    root,
    setUp: (server: ProjectView, repos: ReadonlyArray<string>, onStep?: (step: string) => void) =>
      setUpServerProject({ server, repos, root }, ops, onStep),
    /**
     * Tracks a single-repository project's checkout in its server project and archives the old
     * project. Nothing on disk changes, and unarchiving brings the old project back.
     */
    moveInto: async (project: EnvironmentProject, server: ProjectView) => {
      const target = await setUpServerProject({ server, repos: [], root }, ops);
      await ops.track(target, [{ path: project.workspaceRoot, name: project.title }]);
      await update(project, { archived: true });
      return target;
    },
  };
}
