import { LOCAL_API_PREFIX, ThreadTaskRequest } from "@conditoris/client/localApi";
import { type RouteRequest, RouteView } from "@conditoris/client/route";
import * as Schema from "effect/Schema";

import { decodeWith, proxied, send } from "../codeitorisApi";

const decodeRoute = decodeWith(Schema.decodeUnknownSync(RouteView));
const encodeThreadTask = Schema.encodeSync(ThreadTaskRequest);
// Past this the person is better off picking the project themselves.
const ROUTE_TIMEOUT_MS = 10_000;

export const routeApi = {
  /** Where the backend says a prompt belongs. */
  route: (request: RouteRequest) =>
    send("POST", proxied("/route"), request, undefined, AbortSignal.timeout(ROUTE_TIMEOUT_MS)).then(
      decodeRoute,
    ),
  /** Has this machine's server put the thread's session on the task when it opens. */
  joinOnOpen: (thread: string, taskId: string) =>
    send("POST", `${LOCAL_API_PREFIX}/thread-task`, encodeThreadTask({ thread, taskId })).then(
      () => undefined,
    ),
};
