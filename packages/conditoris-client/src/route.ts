import * as Schema from "effect/Schema";

import { TaskMemberView } from "./board.ts";

/**
 * Body and answer of the backend's `POST /v1/route`, which says where a new prompt belongs before any
 * project is picked: the project, the repositories, and any open task already doing the same work.
 * The `session_route` MCP tool returns the same answer. See plan section 7.13.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

export const RouteRequest = Schema.Struct({
  /** The prompt as typed. Only the first 4000 characters are read. The backend never stores it. */
  prompt: Schema.String,
  /** `global` or a network slug, when the person already has a project open. */
  project: optional(Schema.String),
  /** `owner/name`, when the person already has a repository open. */
  repo: optional(Schema.String),
});
export type RouteRequest = typeof RouteRequest.Type;

/**
 * What the start screen offers first. With `no-access` the caller may not start or join a task
 * there, and `note` says what they lack.
 */
export const RouteAction = Schema.Literals([
  "join-own",
  "join-teammate",
  "new-task",
  "choose-project",
  "no-access",
]);
export type RouteAction = typeof RouteAction.Type;

/** How the answer was reached: catalogue keywords alone, or keywords and then the model. */
export const RouteRanking = Schema.Literals(["keywords", "model"]);
export type RouteRanking = typeof RouteRanking.Type;

export const RouteProjectView = Schema.Struct({
  /** `global` or a network slug. */
  slug: Schema.String,
  /** `Global` or the network's display name. */
  name: Schema.String,
  kind: Schema.Literals(["global", "network"]),
  /** One plain line on why this project. */
  reason: Schema.String,
});
export type RouteProjectView = typeof RouteProjectView.Type;

/** A repository, or a module of one, the work most likely touches. */
export const RouteRepoView = Schema.Struct({
  /** `owner/name`. */
  repo: Schema.String,
  /** The module's label, when the match was a module. */
  module: optional(Schema.String),
  /** `global` or the owning network's slug. */
  owner: Schema.String,
  /** Words of the prompt that led here. Empty when the model or the open repository picked it. */
  matched: Schema.Array(Schema.String),
});
export type RouteRepoView = typeof RouteRepoView.Type;

export const RouteBranchView = Schema.Struct({
  repo: Schema.String,
  branch: optional(Schema.String),
  sessionId: Schema.String,
  /** The local worktree, only on the caller's own sessions. */
  path: optional(Schema.String),
});
export type RouteBranchView = typeof RouteBranchView.Type;

/** An open or paused task that looks like the same work. */
export const RouteTaskView = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** `global` or a network slug. */
  project: Schema.String,
  /** `active` or `paused`. Done and abandoned tasks are never offered. */
  status: Schema.Literals(["active", "paused"]),
  owner: TaskMemberView,
  /** True when the caller owns it. */
  mine: Schema.Boolean,
  /** False when the caller lacks `develop` on its project. */
  canJoin: Schema.Boolean,
  /** Repositories its sessions and claims work in. */
  repos: Schema.Array(Schema.String),
  /** Worktree branches its sessions use, the most recent sessions first. */
  branches: Schema.Array(RouteBranchView),
  lastActivityAt: Schema.String,
  /** One plain line on why it matches. */
  why: Schema.String,
});
export type RouteTaskView = typeof RouteTaskView.Type;

export const RouteView = Schema.Struct({
  project: RouteProjectView,
  /**
   * False when two projects are about as likely, or the keywords were weak and the model gave no
   * answer. The start screen then asks the person to pick from `choices`.
   */
  confident: Schema.Boolean,
  /**
   * When not confident: the top two projects, best first, or every project when the prompt matched
   * nothing. With `choose-project` only projects where the caller holds `develop`. Empty when
   * confident.
   */
  choices: Schema.Array(RouteProjectView),
  repos: Schema.Array(RouteRepoView),
  /** Best match first, at most 3. The caller's own tasks rank ahead of a teammate's on a close match. */
  tasks: Schema.Array(RouteTaskView),
  action: RouteAction,
  /** The task `join-own` or `join-teammate` refers to. Always `tasks[0].id` then. */
  taskId: optional(Schema.String),
  /**
   * False when the work touches no repository's files, such as creating a repository or changing who
   * can access one. `repos` is then empty. Older backends leave it out, which reads as true.
   */
  needsCode: optional(Schema.Boolean),
  ranking: RouteRanking,
  /** Why the model was not used or its answer was dropped, or with `no-access` what the caller lacks. For a person to read. */
  note: optional(Schema.String),
});
export type RouteView = typeof RouteView.Type;
