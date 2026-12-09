import {
  type PinKind,
  StartPlanView,
  type SummaryList,
  SummaryRowView,
  SummarySeed,
  SummaryView,
} from "@conditoris/client/summaries";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

const decodeRows = decodeWith(Schema.decodeUnknownSync(Schema.Array(SummaryRowView)));
const decodeSummary = decodeWith(Schema.decodeUnknownSync(SummaryView));
const decodePlan = decodeWith(Schema.decodeUnknownSync(StartPlanView));
const decodeSeed = decodeWith(Schema.decodeUnknownSync(SummarySeed));
const ignore = () => undefined;

const path = (id: string, rest = "") => `/summaries/${encodeURIComponent(id)}${rest}`;

/** The backend's smart summary routes, through this environment's proxy. */
export const summariesApi = {
  list: (list: SummaryList) => callBackend("GET", "/summaries", decodeRows, { query: { list } }),
  /** Resolves every reference now, and adds the summary to the viewer's `shared` list. */
  get: (id: string) => callBackend("GET", path(id), decodeSummary),
  /** Writes a narrative only the viewer sees. Everyone else keeps reading the author's. */
  refresh: (id: string) => callBackend("POST", path(id, "/refresh"), decodeSummary),
  setExpiry: (id: string, expiresAt: string | null) =>
    callBackend("PATCH", path(id), decodeSummary, {
      body: expiresAt === null ? { keepForever: true } : { expiresAt },
    }),
  removeRef: (id: string, refId: string) =>
    callBackend("PATCH", path(id), decodeSummary, { body: { removeRefs: [refId] } }),
  delete: (id: string) => callBackend("DELETE", path(id), ignore),
  /** Posts the link and topic line on the pull request or ticket. Author only. */
  pin: (id: string, kind: PinKind, target: string) =>
    callBackend("POST", path(id, "/pin"), ignore, { body: { kind, target } }),
  startPlan: (id: string) => callBackend("GET", path(id, "/start"), decodePlan),
  /** Adds the summary to one of the viewer's own live sessions. */
  continueIn: (id: string, sessionId: string) =>
    callBackend("POST", path(id, "/continue"), decodeSeed, { body: { sessionId } }),
};
