import type { NetworkView, ProjectView } from "@conditoris/client/memory";
import type { FolderRepoView } from "@conditoris/client/tickets";
import type { RepositoryIdentity } from "@t3tools/contracts";
import { useEffect } from "react";
import { create } from "zustand";

import { repoName } from "../ask/askModel";
import { codeitorisApi } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { usePendingActionsStore } from "../deploy/pendingActionsStore";
import { holds, loadMemberAccess } from "../memberAccess";

const GLOBAL = "global";
// Permissions change in the dashboard without telling Codeitoris, so the answer goes stale.
const STALE_MS = 5 * 60_000;

/** Where the member may start a hotfix. */
export interface HotfixAccess {
  /** The networks they hold `deploy` on. */
  readonly networks: ReadonlyArray<NetworkView>;
  /** The repositories that run on those, as the catalogue spells them. */
  readonly repos: ReadonlyArray<{ readonly name: string; readonly project: string }>;
  readonly folderRepos: ReadonlyArray<FolderRepoView>;
}

export function hotfixAccess(
  { access, networks, projects }: Awaited<ReturnType<typeof loadMemberAccess>>,
  folderRepos: ReadonlyArray<FolderRepoView>,
): HotfixAccess {
  const deployable = (project: ProjectView) => holds(access, "deploy", project.slug);
  return {
    networks: networks.filter((network) => holds(access, "deploy", network.slug)),
    repos: projects
      .filter(deployable)
      .flatMap((project) =>
        project.repos.map((repo) => ({ name: repo.name, project: project.slug })),
      ),
    folderRepos,
  };
}

/** The repositories a hotfix of `network` can touch: its own and the ones every network runs. */
export const reposOn = (access: HotfixAccess, network: string): ReadonlyArray<string> =>
  access.repos
    .filter((repo) => repo.project === network || repo.project === GLOBAL)
    .map((repo) => repo.name);

export interface ChatProject {
  readonly workspaceRoot: string;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  readonly trackedFolders?: ReadonlyArray<{ readonly path: string }> | undefined;
}

export interface HotfixPlace {
  /** Null when the repositories run on several networks, so the person has to say which. */
  readonly network: string | null;
  readonly repos: ReadonlyArray<string>;
}

/** Which network and repositories a chat in `project` can hotfix, or null when there are none. */
export function hotfixPlace(access: HotfixAccess, project: ChatProject): HotfixPlace | null {
  const named = (names: ReadonlyArray<string | null | undefined>) => {
    const wanted = new Set(names.flatMap((name) => (name == null ? [] : [name.toLowerCase()])));
    return access.repos.filter((repo) => wanted.has(repo.name.toLowerCase()));
  };
  const inFolder = (folder: string) =>
    access.folderRepos.filter((entry) => entry.folder === folder).map((entry) => entry.name);
  const own = named([
    project.repositoryIdentity == null ? null : repoName(project.repositoryIdentity),
    ...inFolder(project.workspaceRoot),
  ]);
  const repos =
    own.length > 0
      ? own
      : named((project.trackedFolders ?? []).flatMap((folder) => inFolder(folder.path)));
  if (repos.length === 0 || access.networks.length === 0) return null;
  const networks = new Set(repos.map((repo) => repo.project).filter((slug) => slug !== GLOBAL));
  const only = access.networks.length === 1 ? access.networks[0]!.slug : null;
  return {
    network: networks.size === 1 ? [...networks][0]! : only,
    repos: repos.map((repo) => repo.name),
  };
}

interface HotfixAccessState {
  readonly access: HotfixAccess | null;
  /** Whose access it is, so another account signing in never gets it. */
  readonly member: string | null;
  readonly loadedAt: number;
}

export const useHotfixAccessStore = create<HotfixAccessState>()(() => ({
  access: null,
  member: null,
  loadedAt: 0,
}));

let inFlight: string | null = null;

function loadIfStale(member: string): void {
  const state = useHotfixAccessStore.getState();
  if (inFlight === member) return;
  if (state.member === member && Date.now() - state.loadedAt < STALE_MS) return;
  inFlight = member;
  void Promise.all([loadMemberAccess(), codeitorisApi.folderRepos().catch(() => [])])
    .then(
      ([loaded, folders]) => {
        if (inFlight !== member) return;
        useHotfixAccessStore.setState({
          access: hotfixAccess(loaded, folders),
          member,
          loadedAt: Date.now(),
        });
      },
      // Without an answer nothing offers a hotfix, and the next chat that opens asks again.
      () => undefined,
    )
    .finally(() => {
      if (inFlight === member) inFlight = null;
    });
}

/** What the member may hotfix. Null while unknown, without `deploy`, or while the backend is down. */
export function useHotfixAccess(): HotfixAccess | null {
  const deployer = usePendingActionsStore((state) => state.deployer);
  const member = useCodeitorisStatusStore((state) =>
    state.loadError === null &&
    state.status?.account.state === "signed-in" &&
    state.status.reachability?.reachable === true
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const usable = deployer === true ? member : null;
  const access = useHotfixAccessStore((state) => (state.member === usable ? state.access : null));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the member's networks once they are known to deploy, so a send never has to wait for it.
  useEffect(() => {
    if (usable !== null) loadIfStale(usable);
  }, [usable]);
  return usable !== null && access !== null && access.networks.length > 0 ? access : null;
}
