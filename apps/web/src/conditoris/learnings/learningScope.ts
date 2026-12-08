import type { NetworkView, ProjectView } from "@conditoris/client/memory";
import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";
import { holds, holdsAnywhere, type MemberAccess } from "../memberAccess";
import { messageOf } from "../useBackendData";
import type { ScopeRequest } from "./learningsApi";

export type ScopeLevel = ScopeRequest["level"];

/** What the scope fields hold while the member fills them in. */
export interface ScopeDraft {
  readonly level: ScopeLevel;
  readonly network: string;
  readonly repo: string;
  readonly paths: string;
}

export const LEVEL_LABEL: Record<ScopeLevel, string> = {
  personal: "Only me",
  global: "Every network",
  network: "One network",
  repo: "One repository",
  module: "Some paths in a repository",
};

/** Where the member may put a learning: each needs `develop` there, as the backend checks. */
export interface ScopeChoices {
  readonly levels: ReadonlyArray<ScopeLevel>;
  readonly networks: ReadonlyArray<NetworkView>;
  readonly repos: ReadonlyArray<string>;
}

export function scopeChoices(
  access: MemberAccess,
  networks: ReadonlyArray<NetworkView>,
  projects: ReadonlyArray<ProjectView>,
  withPersonal: boolean,
): ScopeChoices {
  const developNetworks = networks.filter((network) => holds(access, "develop", network.slug));
  const repos = projects
    .filter((project) => holds(access, "develop", project.slug))
    .flatMap((project) => project.repos.map((repo) => repo.name))
    .toSorted((a, b) => a.localeCompare(b));
  const levels: ScopeLevel[] = [];
  if (holdsAnywhere(access, "develop")) {
    if (withPersonal) levels.push("personal");
    levels.push("global");
  }
  if (developNetworks.length > 0) levels.push("network");
  if (repos.length > 0) levels.push("repo", "module");
  return { levels, networks: developNetworks, repos };
}

export function emptyScope(choices: ScopeChoices): ScopeDraft {
  return {
    level: choices.levels[0] ?? "personal",
    network: choices.networks[0]?.slug ?? "",
    repo: choices.repos[0] ?? "",
    paths: "",
  };
}

/** One item per line or comma, as the paths and triggers fields take them. */
export const splitList = (value: string) =>
  value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter((item) => item !== "");

/** The scope as the backend takes it, or why it is not ready to send. */
export function scopeRequest(
  draft: ScopeDraft,
):
  | { readonly ok: true; readonly scope: ScopeRequest }
  | { readonly ok: false; readonly reason: string } {
  switch (draft.level) {
    case "personal":
    case "global":
      return { ok: true, scope: { level: draft.level, paths: [] } };
    case "network":
      return draft.network === ""
        ? { ok: false, reason: "Pick a network." }
        : { ok: true, scope: { level: "network", network: draft.network, paths: [] } };
    case "repo":
    case "module": {
      if (draft.repo === "") return { ok: false, reason: "Pick a repository." };
      const paths = draft.level === "module" ? splitList(draft.paths) : [];
      if (draft.level === "module" && paths.length === 0) {
        return { ok: false, reason: "Add at least one path, such as src/billing/**." };
      }
      return { ok: true, scope: { level: draft.level, repo: draft.repo, paths } };
    }
  }
}

const isApiError = Schema.is(CodeitorisApiError);

/**
 * Why the backend turned a learning down, in the terms the form shows: text that still looks like a
 * secret after masking, the hourly cap, or anything else as the backend worded it.
 */
export type RecordProblem =
  | { readonly kind: "secret"; readonly message: string }
  | { readonly kind: "cap"; readonly message: string }
  | { readonly kind: "other"; readonly message: string };

export function recordProblem(cause: unknown): RecordProblem {
  if (!isApiError(cause)) return { kind: "other", message: messageOf(cause) };
  if (cause.code === "learning.secret") return { kind: "secret", message: cause.detail };
  if (cause.status === 429) return { kind: "cap", message: cause.detail };
  return { kind: "other", message: cause.detail };
}
