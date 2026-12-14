import { makePipelineClient, type PipelineClient } from "@conditoris/client/pipeline";

import { callBackend, decodeWith } from "../codeitorisApi";

export type PipelineApi = PipelineClient;

const backendPipelineApi: PipelineApi = makePipelineClient((method, path, decode, options) =>
  callBackend(method, path, decodeWith(decode), options),
);

function samplePipelineApi(): PipelineApi {
  // A dynamic import behind the dev flag, so a production bundle never carries the fixtures.
  const load = () => import("./pipelineStub").then((module) => module.stubPipelineApi);
  return {
    pipeline: () => load().then((api) => api.pipeline()),
    plan: (request) => load().then((api) => api.plan(request)),
    start: (request) => load().then((api) => api.start(request)),
    move: (id) => load().then((api) => api.move(id)),
    cancel: (id, reason) => load().then((api) => api.cancel(id, reason)),
    stop: (id) => load().then((api) => api.stop(id)),
    pause: (id) => load().then((api) => api.pause(id)),
    resume: (id) => load().then((api) => api.resume(id)),
  };
}

export const pipelineApi: PipelineApi =
  import.meta.env.DEV && import.meta.env.VITE_DEPLOY_SAMPLE === "1"
    ? samplePipelineApi()
    : backendPipelineApi;
