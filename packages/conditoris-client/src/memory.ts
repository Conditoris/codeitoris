import * as Schema from "effect/Schema";

/**
 * Bodies of the backend's `/v1/learnings`, `/v1/skills` and `/v1/catalog` routes, as the Learnings
 * and Skills pages read them. Timestamps are ISO-8601. The backend leaves out fields that hold
 * their default, so every defaulted field is optional here.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));
const optionalList = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.Array(schema));

export const Capability = Schema.Literals(["view", "develop", "deploy", "admin"]);
export type Capability = typeof Capability.Type;

export const NetworkView = Schema.Struct({
  slug: Schema.String,
  displayName: Schema.String,
  capability: Capability,
});
export type NetworkView = typeof NetworkView.Type;

export const ProjectView = Schema.Struct({
  slug: Schema.String,
  displayName: Schema.String,
  repos: Schema.Array(Schema.Struct({ name: Schema.String })),
});
export type ProjectView = typeof ProjectView.Type;

export const ScopeView = Schema.Struct({
  level: Schema.String,
  label: Schema.String,
  network: optional(Schema.String),
  repo: optional(Schema.String),
  paths: optionalList(Schema.String),
});
export type ScopeView = typeof ScopeView.Type;

export const LearningView = Schema.Struct({
  id: Schema.String,
  scope: ScopeView,
  kind: Schema.String,
  text: Schema.String,
  rationale: optional(Schema.String),
  triggers: Schema.Array(Schema.String),
  priority: Schema.Number,
  status: Schema.String,
  author: Schema.Struct({
    name: Schema.String,
    memberId: optional(Schema.String),
    seed: Schema.optionalKey(Schema.Boolean),
  }),
  sourceRepo: optional(Schema.String),
  sourceCommit: optional(Schema.String),
  evidence: Schema.Array(
    Schema.Struct({ source: Schema.String, quote: Schema.String, date: optional(Schema.String) }),
  ),
  confidence: optional(Schema.String),
  createdAt: Schema.String,
  useCount: Schema.Number,
  tokens: Schema.Number,
  cost: Schema.Number,
  secondLook: Schema.Struct({
    state: Schema.String,
    byName: optional(Schema.String),
    at: optional(Schema.String),
    askingYou: Schema.optionalKey(Schema.Boolean),
  }),
  corrects: optional(Schema.String),
  veto: optional(
    Schema.Struct({
      byName: Schema.String,
      reason: Schema.String,
      correctionId: Schema.String,
      at: Schema.String,
    }),
  ),
  lastCutAt: optional(Schema.String),
  supersededBy: optional(Schema.String),
  mine: Schema.Boolean,
});
export type LearningView = typeof LearningView.Type;

export const LearningDetailView = Schema.Struct({
  learning: LearningView,
  chain: Schema.Array(LearningView),
});
export type LearningDetailView = typeof LearningDetailView.Type;

/** What recording a learning gave: `preview` for a dry run, `duplicate` when a live one already says it. */
export const RecordedView = Schema.Struct({
  outcome: Schema.Literals(["recorded", "duplicate", "preview"]),
  id: optional(Schema.String),
  scope: Schema.String,
  text: Schema.String,
  masked: Schema.Boolean,
  priority: optional(Schema.Number),
  secondLook: optional(Schema.String),
  note: Schema.String,
});
export type RecordedView = typeof RecordedView.Type;

export const ProjectUsageView = Schema.Struct({
  project: Schema.String,
  sessions: Schema.Number,
  team: Schema.Number,
  personal: optional(Schema.Number),
});
export type ProjectUsageView = typeof ProjectUsageView.Type;

export const SuggestionKind = Schema.Literals(["merge", "contradiction", "stale"]);
export type SuggestionKind = typeof SuggestionKind.Type;

/** A tidy-up the model proposed. Nothing changes until a person accepts it. */
export const SuggestionView = Schema.Struct({
  id: Schema.String,
  kind: SuggestionKind,
  learnings: Schema.Array(LearningView),
  proposedText: optional(Schema.String),
  reason: Schema.String,
  state: Schema.Literals(["open", "accepted", "dismissed"]),
  createdAt: Schema.String,
  decidedBy: optional(Schema.String),
  decidedAt: optional(Schema.String),
});
export type SuggestionView = typeof SuggestionView.Type;

/** `cap-reached` while today's spend cap holds back the rest until midnight UTC. */
export const SuggestionsView = Schema.Struct({
  state: Schema.Literals(["on", "cap-reached"]),
  running: Schema.Boolean,
  suggestions: Schema.Array(SuggestionView),
  lastRunAt: optional(Schema.String),
  spentTodayUsd: Schema.Number,
  dailyCapUsd: Schema.Number,
});
export type SuggestionsView = typeof SuggestionsView.Type;

export const SuggestionRunView = Schema.Struct({
  outcome: Schema.Literals(["started", "running"]),
});
export type SuggestionRunView = typeof SuggestionRunView.Type;

export const TallyView = Schema.Struct({
  up: Schema.Number,
  down: Schema.Number,
  net: Schema.Number,
  threshold: Schema.Number,
  passes: Schema.Boolean,
  waitingOn: Schema.Array(Schema.String),
});
export type TallyView = typeof TallyView.Type;

/** Declared ahead of the summary, which carries the caller's vote. */
const VoteFields = {
  memberId: Schema.String,
  memberName: Schema.String,
  revision: Schema.Number,
  up: Schema.Boolean,
  comment: optional(Schema.String),
  withdrawn: Schema.Boolean,
  counts: Schema.Boolean,
  blocking: Schema.Boolean,
  at: Schema.String,
};

/**
 * `authorId` and `myVote` come from a newer backend. A key that is absent means the backend does
 * not send it yet; `myVote: null` means the caller has not voted.
 */
export const ProposalSummaryView = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  skillId: optional(Schema.String),
  name: Schema.String,
  description: Schema.String,
  scope: Schema.String,
  state: Schema.String,
  revision: Schema.Number,
  authorName: Schema.String,
  authorId: optional(Schema.String),
  myVote: optional(Schema.Struct(VoteFields)),
  byAgent: Schema.Boolean,
  seed: Schema.Boolean,
  tally: optional(TallyView),
  outcomeReasons: optionalList(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  decidedAt: optional(Schema.String),
});
export type ProposalSummaryView = typeof ProposalSummaryView.Type;

export const VoteView = Schema.Struct(VoteFields);
export type VoteView = typeof VoteView.Type;

export const CommandLine = Schema.Struct({
  line: Schema.Number,
  text: Schema.String,
  kinds: Schema.Array(Schema.String),
  added: Schema.Boolean,
});
export type CommandLine = typeof CommandLine.Type;

export const ProposalView = Schema.Struct({
  summary: ProposalSummaryView,
  body: Schema.String,
  rationale: Schema.String,
  baseVersion: optional(Schema.Number),
  diff: Schema.String,
  commands: Schema.Array(CommandLine),
  votes: Schema.Array(VoteView),
  myVote: optional(VoteView),
  revisions: Schema.Array(
    Schema.Struct({ number: Schema.Number, authorName: Schema.String, at: Schema.String }),
  ),
  discussion: Schema.Array(
    Schema.Struct({
      memberName: Schema.String,
      text: Schema.String,
      revision: Schema.Number,
      at: Schema.String,
    }),
  ),
  sourceSessionId: optional(Schema.String),
});
export type ProposalView = typeof ProposalView.Type;

export const SkillView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  scope: Schema.String,
  status: Schema.String,
  version: Schema.Number,
  useCount: Schema.Number,
  suspension: optional(
    Schema.Struct({ memberName: Schema.String, reason: Schema.String, at: Schema.String }),
  ),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type SkillView = typeof SkillView.Type;

export const SkillDetailView = Schema.Struct({
  skill: SkillView,
  body: Schema.String,
  hash: Schema.String,
  openProposals: Schema.Array(ProposalSummaryView),
});
export type SkillDetailView = typeof SkillDetailView.Type;

export const SkillHistoryView = Schema.Struct({
  skill: SkillView,
  versions: Schema.Array(
    Schema.Struct({
      number: Schema.Number,
      description: Schema.String,
      authorName: Schema.String,
      proposalId: Schema.String,
      createdAt: Schema.String,
    }),
  ),
  proposals: Schema.Array(ProposalSummaryView),
});
export type SkillHistoryView = typeof SkillHistoryView.Type;

export const SkillSyncView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  scope: Schema.String,
  target: Schema.String,
  repos: Schema.Array(Schema.String),
  version: Schema.Number,
  hash: Schema.String,
  content: Schema.String,
});
export type SkillSyncView = typeof SkillSyncView.Type;

/** How one managed skill file compares with what the backend wants on disk. `unknown` when it could not be read. */
export const SkillFileState = Schema.Literals(["current", "missing", "differs", "unknown"]);
export type SkillFileState = typeof SkillFileState.Type;

/**
 * The environment server's `/api/conditoris/skills/disk` answer: where each skill that reaches
 * this member's sessions should be on this machine, and whether it is there.
 */
export const SkillDiskView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  target: Schema.String,
  files: Schema.Array(Schema.Struct({ path: Schema.String, state: SkillFileState })),
});
export type SkillDiskView = typeof SkillDiskView.Type;
