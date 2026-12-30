import * as Schema from "effect/Schema";

/**
 * The backend's `POST /v1/ask`: a quick question answered from learnings, the catalogue and the
 * state brief, without starting a session. The backend leaves out fields that hold their default.
 */

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(Schema.NullOr(schema));

/** `global`, a network's slug, or left out to ask about every project the member can view. */
export interface AskRequest {
  readonly question: string;
  readonly project?: string;
}

export const AskSourceView = Schema.Struct({
  /** `learning`, `catalogue` or `state`. */
  kind: Schema.String,
  /** A learning's id, `repo:<owner/name>`, `network:<slug>` or `state`. */
  id: Schema.String,
  label: Schema.String,
  link: optional(Schema.String),
  builtAt: optional(Schema.String),
});
export type AskSourceView = typeof AskSourceView.Type;

export const AskAnswerView = Schema.Struct({
  question: Schema.String,
  answer: Schema.String,
  /** False when nothing the backend knows fully answers it. Missing from an older backend. */
  answered: optional(Schema.Boolean),
  sources: Schema.Array(AskSourceView),
  project: optional(Schema.String),
  /** The first prompt for "Continue in a new chat", and the project it opens in. */
  followUp: Schema.Struct({ project: optional(Schema.String), prompt: Schema.String }),
});
export type AskAnswerView = typeof AskAnswerView.Type;

/** Problem codes the route answers with. */
export const ASK_OFF = "ask.off";
export const ASK_SPEND_CAP = "ask.spend-cap";
export const ASK_MODEL_FAILED = "ask.model-failed";
export const ASK_SECRET = "ask.secret";
export const ASK_TOO_LONG = "ask.too-long";
