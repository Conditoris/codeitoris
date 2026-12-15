/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  type Capability,
  NetworkView,
  ProjectView,
  type ScopeView,
} from "@conditoris/client/memory";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "./codeitorisApi";
import { serverDisplayName } from "./serverProjects/serverName";

const GLOBAL = "global";

const RANK: Record<Capability, number> = { view: 1, develop: 2, deploy: 3, admin: 4 };

/**
 * What the signed-in member holds on each network, and which project owns each repository, so a
 * page can tell which of the backend's actions the member may take before offering them. The
 * backend checks again on every call.
 */
export interface MemberAccess {
  readonly networks: ReadonlyMap<string, Capability>;
  readonly repoProjects: ReadonlyMap<string, string>;
}

export function memberAccess(
  networks: ReadonlyArray<NetworkView>,
  projects: ReadonlyArray<ProjectView>,
): MemberAccess {
  const repoProjects = new Map<string, string>();
  for (const project of projects) {
    for (const repo of project.repos) repoProjects.set(repo.name.toLowerCase(), project.slug);
  }
  return {
    networks: new Map(networks.map((network) => [network.slug, network.capability])),
    repoProjects,
  };
}

/** The global project asks for the capability on any network. Null is a project nobody can see. */
export function holds(access: MemberAccess, capability: Capability, project: string | null) {
  if (project === null) return false;
  const held = project === GLOBAL ? [...access.networks.values()] : [access.networks.get(project)];
  return held.some((value) => value !== undefined && RANK[value] >= RANK[capability]);
}

export const holdsAnywhere = (access: MemberAccess, capability: Capability) =>
  holds(access, capability, GLOBAL);

const repoProject = (access: MemberAccess, repo: string | null | undefined) =>
  repo == null ? null : (access.repoProjects.get(repo.toLowerCase()) ?? null);

/** The project whose capabilities govern a team learning. Null for a personal one. */
export function learningProject(access: MemberAccess, scope: ScopeView): string | null {
  switch (scope.level) {
    case "global":
      return GLOBAL;
    case "network":
      return scope.network ?? null;
    case "repo":
    case "module":
      return repoProject(access, scope.repo);
    default:
      return null;
  }
}

/** The project behind a skill scope: `global`, `network:<slug>` or `repo:<owner/name>`. */
export function skillProject(access: MemberAccess, scope: string): string | null {
  if (scope === GLOBAL) return GLOBAL;
  if (scope.startsWith("network:")) return scope.slice("network:".length);
  if (scope.startsWith("repo:")) return repoProject(access, scope.slice("repo:".length));
  return null;
}

/** A skill scope as people say it: "All networks", a network slug or a repository name. */
export function skillScopeLabel(scope: string): string {
  if (scope === GLOBAL) return "All networks";
  return scope.replace(/^(network|repo):/, "");
}

const decodeNetworks = decodeWith(Schema.decodeUnknownSync(Schema.Array(NetworkView)));
const decodeProjectList = Schema.decodeUnknownSync(Schema.Array(ProjectView));
const decodeProjects = decodeWith((json) =>
  decodeProjectList(json).map((project) => ({
    ...project,
    displayName: serverDisplayName(project.slug, project.displayName),
  })),
);

/** The catalogue's projects, with the repositories each owns. */
export const loadCatalogProjects = () => callBackend("GET", "/catalog/projects", decodeProjects);

export const loadMemberAccess = () =>
  Promise.all([
    callBackend("GET", "/catalog/networks", decodeNetworks),
    loadCatalogProjects(),
  ]).then(([networks, projects]) => ({
    access: memberAccess(networks, projects),
    networks,
    projects,
  }));
