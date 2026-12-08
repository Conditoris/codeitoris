import {
  ProposalSummaryView,
  ProposalView,
  SkillDetailView,
  SkillHistoryView,
  SkillView,
} from "@conditoris/client/memory";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

const decodeSkills = decodeWith(Schema.decodeUnknownSync(Schema.Array(SkillView)));
const decodeSkill = decodeWith(Schema.decodeUnknownSync(SkillView));
const decodeDetail = decodeWith(Schema.decodeUnknownSync(SkillDetailView));
const decodeHistory = decodeWith(Schema.decodeUnknownSync(SkillHistoryView));
const decodeSummaries = decodeWith(Schema.decodeUnknownSync(Schema.Array(ProposalSummaryView)));
const decodeProposal = decodeWith(Schema.decodeUnknownSync(ProposalView));

/** The backend's most per call. Its default of 100 would hide open proposals past that. */
const PROPOSALS_LIMIT = "500";

const skillPath = (id: string, rest = "") => `/skills/${encodeURIComponent(id)}${rest}`;
const proposalPath = (id: string, rest = "") =>
  `/skills/proposals/${encodeURIComponent(id)}${rest}`;

/** A proposal as the Skills page files it. See the backend's `ProposeRequest`. */
export type ProposeRequest =
  | {
      readonly kind: "new";
      readonly name: string;
      readonly description: string;
      readonly scope: string;
      readonly body: string;
      readonly rationale: string;
    }
  | {
      readonly kind: "edit";
      readonly skillId: string;
      readonly description: string;
      readonly body: string;
      readonly rationale: string;
    }
  | { readonly kind: "retire"; readonly skillId: string; readonly rationale: string };

export interface ReviseRequest {
  readonly description: string;
  readonly body: string;
  readonly rationale: string;
}

export const skillsApi = {
  list: () => callBackend("GET", "/skills", decodeSkills),
  detail: (id: string) => callBackend("GET", skillPath(id), decodeDetail),
  history: (id: string) => callBackend("GET", skillPath(id, "/history"), decodeHistory),
  suspend: (id: string, reason: string) =>
    callBackend("POST", skillPath(id, "/suspend"), decodeSkill, { body: { reason } }),
  proposals: (state: "open" | "accepted" | "rejected" | "withdrawn") =>
    callBackend("GET", "/skills/proposals", decodeSummaries, {
      query: { state, limit: PROPOSALS_LIMIT },
    }),
  proposal: (id: string) => callBackend("GET", proposalPath(id), decodeProposal),
  propose: (request: ProposeRequest) =>
    callBackend("POST", "/skills/proposals", decodeProposal, { body: request }),
  revise: (id: string, request: ReviseRequest) =>
    callBackend("POST", proposalPath(id, "/revisions"), decodeProposal, { body: request }),
  withdraw: (id: string) => callBackend("POST", proposalPath(id, "/withdraw"), decodeProposal),
  vote: (id: string, vote: { up: boolean; revision: number; comment?: string }) =>
    callBackend("PUT", proposalPath(id, "/vote"), decodeProposal, { body: vote }),
  withdrawVote: (id: string) => callBackend("DELETE", proposalPath(id, "/vote"), decodeProposal),
  comment: (id: string, text: string) =>
    callBackend("POST", proposalPath(id, "/comments"), decodeProposal, { body: { text } }),
};
