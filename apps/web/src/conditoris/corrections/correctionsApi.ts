import {
  type CacheRequest,
  CorrectionDraftView,
  type DraftFile,
  PlacedFileView,
  type PlaceRequest,
} from "@conditoris/client/corrections";
import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith, send } from "../codeitorisApi";

const decodeDraft = decodeWith(Schema.decodeUnknownSync(CorrectionDraftView));
const decodePlaced = decodeWith(
  Schema.decodeUnknownSync(Schema.Struct({ files: Schema.Array(PlacedFileView) })),
);

const reviewPath = (sessionId: string) => `/sessions/${encodeURIComponent(sessionId)}/review`;

/** The session's correction draft on the backend, and the parts of it only this machine holds. */
export const correctionsApi = {
  draft: (sessionId: string) => callBackend("GET", reviewPath(sessionId), decodeDraft),
  save: (sessionId: string, files: ReadonlyArray<DraftFile>) =>
    callBackend("PUT", reviewPath(sessionId), decodeDraft, { body: { files } }),
  discard: (sessionId: string) => callBackend("DELETE", reviewPath(sessionId), () => undefined),
  submit: (sessionId: string) =>
    callBackend("POST", `${reviewPath(sessionId)}/submit`, decodeDraft),
  /** Opens a sent draft again, refused with `review.delivering` once its machine picked it up. */
  withdraw: (sessionId: string) =>
    callBackend("POST", `${reviewPath(sessionId)}/withdraw`, decodeDraft),
  /** Where each correction sits in `folder` on this machine. */
  place: (request: PlaceRequest) =>
    send("POST", `${LOCAL_API_PREFIX}/review/place`, request).then(decodePlaced),
  /** Keeps the original code of corrections written here, on this machine only. */
  keepOriginals: (request: CacheRequest) =>
    send("POST", `${LOCAL_API_PREFIX}/review/cache`, request).then(() => undefined),
};
