import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";
import {
  DevPoolView,
  type FormAnswers,
  LeaseView,
  MessageView,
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
const decodeMessage = decodeWith(Schema.decodeUnknownSync(MessageView));

const server = (name: string) => `/devservers/${encodeURIComponent(name)}`;
const lease = (id: string) => `/devservers/leases/${encodeURIComponent(id)}`;
const backup = (name: string, uuid: string) =>
  `${server(name)}/backups/${encodeURIComponent(uuid)}`;
const confirmed = { query: { confirm: "true" } };

export const devServersApi = {
  pool: () => callBackend("GET", "/devservers", decodePool),
  mine: () => callBackend("GET", "/devservers/mine", decodeMine),
  server: (name: string) => callBackend("GET", server(name), decodeStatus),
  /** Reads the panel now. Fails with 503 while the panel is off or unreachable. */
  sync: () => callBackend("POST", "/devservers/sync", decodePool),
  reset: (name: string) => callBackend("POST", `${server(name)}/reset`, decodeOperation, confirmed),
  extend: (id: string) => callBackend("POST", `${lease(id)}/extend`, decodeLease),
  release: (id: string, answers: FormAnswers) =>
    callBackend("POST", `${lease(id)}/release`, decodeRelease, { body: answers }),
  leaveQueue: (id: string) =>
    callBackend("POST", `/devservers/queue/${encodeURIComponent(id)}/leave`, decodeMine),
  restoreBackup: (name: string, uuid: string) =>
    callBackend("POST", `${backup(name, uuid)}/restore`, decodeMessage, confirmed),
  deleteBackup: (name: string, uuid: string) =>
    callBackend("POST", `${backup(name, uuid)}/delete`, decodeMessage, confirmed),
  start: (name: string) => callBackend("POST", `${server(name)}/start`, decodeMessage),
};
