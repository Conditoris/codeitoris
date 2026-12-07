import * as Layer from "effect/Layer";

import * as CodeitorisConnection from "./CodeitorisConnection.ts";
import { routes } from "./codeitorisHttp.ts";
import * as CodeitorisStore from "./CodeitorisStore.ts";

/** Everything Codeitoris adds to the environment server. `server.ts` merges it into its routes. */
export const layer = routes.pipe(
  Layer.provide(CodeitorisConnection.layer().pipe(Layer.provide(CodeitorisStore.layer))),
);
