import * as Layer from "effect/Layer";

import * as ProjectionStoreV2 from "../orchestration-v2/ProjectionStore.ts";
import * as CodeitorisConnection from "./CodeitorisConnection.ts";
import { routes } from "./codeitorisHttp.ts";
import * as CodeitorisStore from "./CodeitorisStore.ts";
import { reviewCacheLayer } from "./reviewOriginals.ts";
import { codeIntelLayer } from "./codeIntel/codeIntel.ts";
import * as TaskWakes from "./taskWakes.ts";
import { routes as testPilotRoutes } from "./testpilot/routes.ts";
import * as TestPilot from "./testpilot/service.ts";

const connection = CodeitorisConnection.layer().pipe(Layer.provide(CodeitorisStore.layer));
const testPilot = TestPilot.layer.pipe(Layer.provideMerge(connection));

/** Everything Codeitoris adds to the environment server. `server.ts` merges it into its routes. */
export const layer = Layer.mergeAll(
  routes,
  testPilotRoutes,
  TaskWakes.layer().pipe(Layer.provide(ProjectionStoreV2.layer)),
).pipe(Layer.provide(Layer.mergeAll(testPilot, reviewCacheLayer, codeIntelLayer)));
