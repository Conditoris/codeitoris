import {
  type CodeIntelRequest,
  type CodeIntelSettings,
  CodeIntelStatus,
  HoverAnswer,
  LocationsAnswer,
} from "@conditoris/client/codeIntel";
import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";

import { decodeWith, send } from "../codeitorisApi";

const PREFIX = `${LOCAL_API_PREFIX}/code-intel`;

const decodeLocations = decodeWith(Schema.decodeUnknownSync(LocationsAnswer));
const decodeHover = decodeWith(Schema.decodeUnknownSync(HoverAnswer));
const decodeStatus = decodeWith(Schema.decodeUnknownSync(CodeIntelStatus));

export const findDefinition = (request: CodeIntelRequest, signal?: AbortSignal) =>
  send("POST", `${PREFIX}/definition`, request, undefined, signal).then(decodeLocations);

export const findReferences = (request: CodeIntelRequest, signal?: AbortSignal) =>
  send("POST", `${PREFIX}/references`, request, undefined, signal).then(decodeLocations);

export const describeSymbol = (request: CodeIntelRequest) =>
  send("POST", `${PREFIX}/hover`, request).then(decodeHover);

export const loadCodeIntelStatus = () => send("GET", `${PREFIX}/status`).then(decodeStatus);

export const saveCodeIntelSettings = (settings: CodeIntelSettings) =>
  send("POST", `${PREFIX}/settings`, settings).then(decodeStatus);

export const stopLanguageServer = (root: string) =>
  send("POST", `${PREFIX}/stop`, { root }).then(decodeStatus);
