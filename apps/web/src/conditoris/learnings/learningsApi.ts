import {
  LearningDetailView,
  LearningView,
  ProjectUsageView,
  RecordedView,
  SuggestionRunView,
  SuggestionsView,
  SuggestionView,
} from "@conditoris/client/memory";
import * as Schema from "effect/Schema";

import { CodeitorisApiError, callBackend, decodeWith } from "../codeitorisApi";
import { suggestionsOffLine } from "./learningPresentation";

const decodeList = decodeWith(Schema.decodeUnknownSync(Schema.Array(LearningView)));
const decodeOne = decodeWith(Schema.decodeUnknownSync(LearningView));
const decodeDetail = decodeWith(Schema.decodeUnknownSync(LearningDetailView));
const decodeRecorded = decodeWith(Schema.decodeUnknownSync(RecordedView));
const decodeUsage = decodeWith(Schema.decodeUnknownSync(Schema.Array(ProjectUsageView)));
const decodeSuggestions = decodeWith(Schema.decodeUnknownSync(SuggestionsView));
const decodeSuggestion = decodeWith(Schema.decodeUnknownSync(SuggestionView));
const decodeRun = decodeWith(Schema.decodeUnknownSync(SuggestionRunView));
const nothing = () => undefined;
const isApiError = Schema.is(CodeitorisApiError);

/** Where a learning applies, as the record and move routes take it. */
export interface ScopeRequest {
  readonly level: "global" | "network" | "repo" | "module" | "personal";
  readonly network?: string;
  readonly repo?: string;
  readonly paths: ReadonlyArray<string>;
}

export type LearningKind = "rule" | "fact" | "howto" | "correction";

export interface RecordRequest extends ScopeRequest {
  readonly kind: LearningKind;
  readonly text: string;
  readonly rationale?: string;
  readonly triggers: ReadonlyArray<string>;
}

export type LearningStatusFilter = "live" | "vetoed" | "superseded";

/** The most the list route returns in one call. It sends no total and has no next page. */
export const LIST_LIMIT = 500;

const path = (id: string, rest = "") => `/learnings/${encodeURIComponent(id)}${rest}`;

/** Off when the backend answers 503, or 404 from a version without the route. */
export type SuggestionsState =
  | { readonly on: true; readonly view: SuggestionsView }
  | { readonly on: false; readonly reason: string };

/** How a person accepts a suggestion: an edited merge text, the learning a contradiction keeps, or a veto reason. */
export interface SuggestionDecision {
  readonly text?: string | undefined;
  readonly keep?: string | undefined;
  readonly reason?: string | undefined;
}

export const learningsApi = {
  list: (status: LearningStatusFilter) =>
    callBackend("GET", "/learnings", decodeList, { query: { status, limit: String(LIST_LIMIT) } }),
  personal: () => callBackend("GET", "/learnings/personal", decodeList),
  secondLook: () => callBackend("GET", "/learnings/second-look", decodeList),
  usage: () => callBackend("GET", "/learnings/usage", decodeUsage),
  suggestions: (): Promise<SuggestionsState> =>
    callBackend("GET", "/learnings/suggestions", decodeSuggestions).then(
      (view) => ({ on: true, view }) as const,
      (error: unknown) => {
        const reason = isApiError(error) ? suggestionsOffLine(error) : null;
        if (reason === null) throw error;
        return { on: false, reason } as const;
      },
    ),
  findSuggestions: () => callBackend("POST", "/learnings/suggestions/run", decodeRun),
  acceptSuggestion: (id: string, decision: SuggestionDecision) =>
    callBackend(
      "POST",
      `/learnings/suggestions/${encodeURIComponent(id)}/accept`,
      decodeSuggestion,
      {
        body: decision,
      },
    ),
  dismissSuggestion: (id: string) =>
    callBackend(
      "POST",
      `/learnings/suggestions/${encodeURIComponent(id)}/dismiss`,
      decodeSuggestion,
    ),
  record: (request: RecordRequest, dryRun: boolean) =>
    callBackend("POST", "/learnings", decodeRecorded, { body: { ...request, dryRun } }),
  moveToTeam: (id: string, scope: ScopeRequest) =>
    callBackend("POST", path(id, "/scope"), decodeOne, { body: scope }),
  detail: (id: string) => callBackend("GET", path(id), decodeDetail),
  veto: (id: string, reason: string) =>
    callBackend("POST", path(id, "/veto"), decodeDetail, { body: { reason } }),
  confirm: (id: string) => callBackend("POST", path(id, "/confirm"), decodeDetail),
  setPriority: (id: string, priority: number) =>
    callBackend("PUT", path(id, "/priority"), decodeOne, { body: { priority } }),
  editPersonal: (id: string, text: string) =>
    callBackend("PATCH", path(id), decodeOne, { body: { text } }),
  deletePersonal: (id: string) => callBackend("DELETE", path(id), nothing),
};
