import {
  StartListView,
  TicketDetailView,
  TicketStartView,
  TicketView,
} from "@conditoris/client/tickets";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

const decodeStartList = decodeWith(Schema.decodeUnknownSync(StartListView));
const decodeList = decodeWith(Schema.decodeUnknownSync(Schema.Array(TicketView)));
const decodeDetail = decodeWith(Schema.decodeUnknownSync(TicketDetailView));
const decodeStart = decodeWith(Schema.decodeUnknownSync(TicketStartView));

const ticketPath = (key: string) => `/tickets/${encodeURIComponent(key)}`;

export const ticketsApi = {
  /** The get-started list: the member's assigned tickets that have not started. */
  mine: () => callBackend("GET", "/tickets/mine", decodeStartList),
  /** Open tickets on every network the member can view, newest change first. */
  all: () => callBackend("GET", "/tickets", decodeList),
  detail: (key: string) => callBackend("GET", ticketPath(key), decodeDetail),
  /** Moves the ticket to In Progress and returns the branch and first prompt for its thread. */
  start: (key: string) => callBackend("POST", `${ticketPath(key)}/start`, decodeStart),
};
