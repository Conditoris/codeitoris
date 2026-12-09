import * as Schema from "effect/Schema";

/**
 * Code intelligence for the IDE page, plan section 7.4: go-to-definition, hover and find
 * references under `/api/conditoris/code-intel`. Tier 1 finds declarations by name with
 * tree-sitter and is approximate. Tier 2 asks a language server and is exact.
 */

export const CodeIntelTier = Schema.Literals(["exact", "approximate"]);
export type CodeIntelTier = typeof CodeIntelTier.Type;

/** A spot in a file of the session's folder. Lines and columns are 1-based. */
export const CodePosition = Schema.Struct({
  /** Relative to the session's folder, with `/` separators. */
  path: Schema.String,
  line: Schema.Number,
  column: Schema.Number,
});
export type CodePosition = typeof CodePosition.Type;

/** What the page asks about: the word at a spot, as the page read it. */
export const CodeIntelRequest = Schema.Struct({
  folder: Schema.String,
  position: CodePosition,
  /** The identifier under the cursor. Tier 1 searches for it by name. */
  word: Schema.String,
});
export type CodeIntelRequest = typeof CodeIntelRequest.Type;

export const CodeLocation = Schema.Struct({
  /**
   * Relative to the session's folder. Null for a declaration outside it, in a library or the
   * JDK, which the page can describe but not open.
   */
  path: Schema.NullOr(Schema.String),
  line: Schema.Number,
  column: Schema.Number,
  /** The line's text, trimmed, so a list of places reads without opening each. */
  preview: Schema.String,
  /** For a place outside the folder: the file or library it is in. */
  outside: Schema.NullOr(Schema.String),
  /** For tier 1: class, function, property and so on. */
  kind: Schema.NullOr(Schema.String),
});
export type CodeLocation = typeof CodeLocation.Type;

export const LocationsAnswer = Schema.Struct({
  tier: CodeIntelTier,
  locations: Schema.Array(CodeLocation),
  /** Why the answer is approximate, fit to show. Null for an exact answer. */
  reason: Schema.NullOr(Schema.String),
  /** True when there were more places than the answer lists. */
  truncated: Schema.Boolean,
});
export type LocationsAnswer = typeof LocationsAnswer.Type;

export const HoverAnswer = Schema.Struct({
  tier: CodeIntelTier,
  /** Markdown from the language server, or the declaration's lines for tier 1. */
  markdown: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(Schema.String),
});
export type HoverAnswer = typeof HoverAnswer.Type;

export const MAX_LANGUAGE_SERVERS = 4;
export const MAX_IDLE_MINUTES = 120;

/** The person's limit, plan section 7.4. Zero servers leaves tier 1 only. */
export const CodeIntelSettings = Schema.Struct({
  maxServers: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: MAX_LANGUAGE_SERVERS })),
  idleMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_IDLE_MINUTES })),
});
export type CodeIntelSettings = typeof CodeIntelSettings.Type;

export const DEFAULT_CODE_INTEL_SETTINGS: CodeIntelSettings = { maxServers: 2, idleMinutes: 10 };

export const LanguageServerState = Schema.Literals(["starting", "importing", "ready", "failed"]);
export type LanguageServerState = typeof LanguageServerState.Type;

export const LanguageServerView = Schema.Struct({
  /** The repository the server has open. */
  root: Schema.String,
  state: LanguageServerState,
  /** What it is doing or why it failed, fit to show. */
  detail: Schema.NullOr(Schema.String),
  /** Resident memory of the server and its child processes, in MiB. Null until measured. */
  memoryMiB: Schema.NullOr(Schema.Number),
  startedAt: Schema.String,
  lastUsedAt: Schema.String,
});
export type LanguageServerView = typeof LanguageServerView.Type;

/** `GET /api/conditoris/code-intel/status`. */
export const CodeIntelStatus = Schema.Struct({
  settings: CodeIntelSettings,
  /** Null when the Kotlin language server is installed, else what to do about it. */
  missing: Schema.NullOr(Schema.String),
  servers: Schema.Array(LanguageServerView),
});
export type CodeIntelStatus = typeof CodeIntelStatus.Type;
