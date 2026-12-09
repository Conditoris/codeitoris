/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import {
  ASK_MODEL_FAILED,
  ASK_OFF,
  ASK_SECRET,
  ASK_SPEND_CAP,
  type AskSourceView,
} from "@conditoris/client/ask";
import type { RepositoryIdentity } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { CodeitorisApiError } from "../codeitorisApi";

const isApiError = Schema.is(CodeitorisApiError);

/** What the person can do about a refused question. */
type AskNext = "retry" | "all-projects" | "rephrase" | "wait";

export interface AskProblem {
  readonly tone: "info" | "warning" | "error";
  readonly title: string;
  readonly description: string;
  readonly next: AskNext;
}

/**
 * Turns a failed `POST /v1/ask` into what the dialog shows, and the one way forward it offers.
 * `project` is the project the question named, or null for all of them.
 */
export function askProblem(error: unknown, project: string | null): AskProblem {
  if (!isApiError(error)) {
    return {
      tone: "error",
      title: "Could not ask",
      description: error instanceof Error ? error.message : "The request failed.",
      next: "retry",
    };
  }
  if (error.code === ASK_OFF) {
    return {
      tone: "info",
      title: "The ask bar is off",
      description:
        "The backend has no Claude API key, so it can't answer questions. An admin turns it on by setting one. Start a chat in the meantime.",
      next: "wait",
    };
  }
  if (error.code === ASK_SPEND_CAP) {
    return {
      tone: "warning",
      title: "Today's spending cap is reached",
      description:
        "The ask bar answers again tomorrow, once the daily cap resets. Start a chat if it can't wait.",
      next: "wait",
    };
  }
  if (error.code === ASK_MODEL_FAILED) {
    return {
      tone: "error",
      title: "The model did not answer",
      description: "The call to Claude failed. Try again in a moment.",
      next: "retry",
    };
  }
  if (error.code === ASK_SECRET) {
    return {
      tone: "warning",
      title: "That question looks like it holds a secret",
      description: "Take the token or key out of the question and ask again.",
      next: "rephrase",
    };
  }
  if (error.status === 400) {
    return {
      tone: "warning",
      title: "The backend turned the question down",
      description: error.detail,
      next: "rephrase",
    };
  }
  if (error.status === 429) {
    return {
      tone: "warning",
      title: "You've asked a lot this hour",
      description: "Each member has an hourly limit on questions. Ask again later this hour.",
      next: "wait",
    };
  }
  if (error.status === 404 && project === null) {
    return {
      tone: "info",
      title: "This backend has no ask bar yet",
      description: "The ask bar needs a newer version of the Conditoris backend.",
      next: "wait",
    };
  }
  if (error.status === 403 || error.status === 404) {
    return {
      tone: "warning",
      title: "You can't see that project",
      description:
        "The backend has no project by that name that you can view. Ask about all your projects instead.",
      next: "all-projects",
    };
  }
  return {
    tone: "error",
    title: error.status === 0 ? "The backend is unreachable" : "Could not ask",
    description: error.detail,
    next: "retry",
  };
}

// A canonical key is `host/owner/name`.
const tailOf = (canonicalKey: string) => {
  const parts = canonicalKey.split("/");
  return parts.length >= 3 ? parts.slice(-2).join("/").toLowerCase() : null;
};

/** `owner/name` of a repository, lower case, as the catalogue lists it. */
export function repoName(identity: RepositoryIdentity): string | null {
  if (identity.owner !== undefined && identity.name !== undefined) {
    return `${identity.owner}/${identity.name}`.toLowerCase();
  }
  return tailOf(identity.canonicalKey);
}

/** The catalogue project that owns a local project's repository, or its fork's upstream. */
export function catalogueProjectOf(
  identity: RepositoryIdentity | null | undefined,
  repoProjects: ReadonlyMap<string, string>,
): string | null {
  if (identity == null) return null;
  const names = [repoName(identity), identity.origin ? tailOf(identity.origin.canonicalKey) : null];
  for (const name of names) {
    const project = name === null ? undefined : repoProjects.get(name);
    if (project !== undefined) return project;
  }
  return null;
}

interface LocalProject {
  readonly key: string;
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
}

/**
 * The local project a follow-up chat opens in: the open project when it belongs to the answer's
 * project, otherwise the first one that does. With no project named, the open project or the
 * first local one.
 */
export function followUpProject<P extends LocalProject>(
  projects: ReadonlyArray<P>,
  activeKey: string | null,
  wanted: string | null,
  repoProjects: ReadonlyMap<string, string>,
): P | null {
  const fits = (project: P) =>
    wanted === null || catalogueProjectOf(project.repositoryIdentity, repoProjects) === wanted;
  const candidates = projects.filter(fits);
  return candidates.find((project) => project.key === activeKey) ?? candidates[0] ?? null;
}

export type SourceTarget =
  | { readonly kind: "learning"; readonly id: string }
  | { readonly kind: "skill"; readonly id: string }
  | { readonly kind: "web"; readonly url: string }
  | { readonly kind: "none" };

/**
 * Where clicking a source goes: a learning or a skill opens on its page. A kind this version
 * doesn't know shows as its label, with its link if it has a web one.
 */
export function sourceTarget(source: AskSourceView): SourceTarget {
  if (source.kind === "learning") return { kind: "learning", id: source.id };
  if (source.kind === "skill") return { kind: "skill", id: source.id };
  const link = source.link ?? null;
  return link !== null && /^https?:\/\//i.test(link)
    ? { kind: "web", url: link }
    : { kind: "none" };
}

export function sourceLabel(source: AskSourceView, timeZone?: string): string {
  if (source.builtAt == null) return source.label;
  const built = new Date(source.builtAt);
  if (Number.isNaN(built.getTime())) return source.label;
  const time = built.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  return `${source.label}, built ${time}`;
}
