import { StateView } from "@conditoris/client/state";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

const decodeView = decodeWith(Schema.decodeUnknownSync(StateView));

/** The project name the backend gives shared code's state. */
export const SHARED_CODE = "global";

export const stateApi = {
  view: (project: string) =>
    callBackend("GET", `/state/${encodeURIComponent(project)}`, decodeView),
};
