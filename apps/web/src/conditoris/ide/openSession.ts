import { LOCAL_API_PREFIX, SessionOpenRequest } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";

import { send } from "../codeitorisApi";

const encode = Schema.encodeSync(SessionOpenRequest);

/** Has this machine's server register the thread's session with the backend now. */
export const openThreadSession = (thread: string, folder: string) =>
  send("POST", `${LOCAL_API_PREFIX}/session-open`, encode({ thread, folder })).then(
    () => undefined,
  );
