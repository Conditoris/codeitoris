import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";
import {
  DevPoolView,
  type FormAnswers,
  LeaseView,
  MineView,
  OperationView,
  ReleaseView,
  StatusView,
} from "./devServerSchemas";

const decodePool = decodeWith(Schema.decodeUnknownSync(DevPoolView));
const decodeMine = decodeWith(Schema.decodeUnknownSync(MineView));
const decodeStatus = decodeWith(Schema.decodeUnknownSync(StatusView));
const decodeOperation = decodeWith(Schema.decodeUnknownSync(OperationView));
const decodeLease = decodeWith(Schema.decodeUnknownSync(LeaseView));
const decodeRelease = decodeWith(Schema.decodeUnknownSync(ReleaseView));

const server = (name: string) => `/devservers/${encodeURIComponent(name)}`;
const lease = (id: string) => `/devservers/leases/${encodeURIComponent(id)}`;

export const devServersApi = {
  pool: () => callBackend("GET", "/devservers", decodePool),
  mine: () => callBackend("GET", "/devservers/mine", decodeMine),
  server: (name: string) => callBackend("GET", server(name), decodeStatus),
  /** Reads the panel now. Fails with 503 while the panel is off or unreachable. */
  sync: () => callBackend("POST", "/devservers/sync", decodePool),
  reset: (name: string) =>
    callBackend("POST", `${server(name)}/reset`, decodeOperation, { query: { confirm: "true" } }),
  extend: (id: string) => callBackend("POST", `${lease(id)}/extend`, decodeLease),
  release: (id: string, answers: FormAnswers) =>
    callBackend("POST", `${lease(id)}/release`, decodeRelease, { body: answers }),
};
