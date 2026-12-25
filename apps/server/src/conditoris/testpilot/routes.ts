import { TestPilotStatus } from "@conditoris/client/testpilot";
import { AuthOrchestrationReadScope, AuthSettingsWriteScope } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { CodeitorisConnection } from "../CodeitorisConnection.ts";
import type { TestPilotBridge } from "./bridge.ts";
import { json, NO_STORE, problem, route, searchParams } from "../codeitorisHttp.ts";
import { TestPilotService } from "./service.ts";

const PREFIX = "/testpilot";
const UUID = /^[0-9a-fA-F-]{32,36}$/;
const DEFAULT_WIDTH = 854;
const MAX_FRAME_BYTES = 4 * 1024 * 1024;

const intParam = (
  params: URLSearchParams,
  name: string,
  fallback: number,
  min: number,
  max: number,
) => {
  const value = Number(params.get(name) ?? fallback);
  return Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
};

const notRunning = () =>
  problem(404, "codeitoris.testpilot-not-running", "That TestPilot client is not running here.");

const jpeg = (bytes: Uint8Array) =>
  HttpServerResponse.uint8Array(bytes, {
    contentType: "image/jpeg",
    headers: { ...NO_STORE, "x-content-type-options": "nosniff" },
  });

/**
 * The session cookie is SameSite=Lax, so a link on another site still carries it on a top-level GET.
 * The video routes answer only a request with a bearer token, which the desktop app sends, or one a
 * browser marks as from this origin or typed in.
 */
const directOnly = Effect.fn("Codeitoris.TestPilot.directOnly")(function* <E, R>(
  handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
) {
  const { headers } = yield* HttpServerRequest.HttpServerRequest;
  const bearer = /^bearer\s+\S/i.test(headers["authorization"] ?? "");
  const site = headers["sec-fetch-site"];
  if (bearer || site === "same-origin" || site === "none") return yield* handler;
  return problem(
    403,
    "codeitoris.cross-site",
    "TestPilot video is served only to Codeitoris itself.",
  );
});

/** Stops a running step. The page follows the result through `/status`. */
const cancelStep = (
  bridge: TestPilotBridge,
  path: string,
  step: Parameters<TestPilotBridge["setup"]["cancel"]>[0],
) =>
  route(
    "POST",
    `${PREFIX}${path}`,
    AuthSettingsWriteScope,
    Effect.sync(() => {
      bridge.setup.cancel(step);
      return HttpServerResponse.jsonUnsafe(bridge.status(), { headers: NO_STORE });
    }),
  );

/** Starts a setup step and answers at once. The page follows it through `/status`. */
const startStep = (bridge: TestPilotBridge, path: string, step: () => Promise<void>) =>
  route(
    "POST",
    `${PREFIX}${path}`,
    AuthSettingsWriteScope,
    Effect.sync(() => {
      void step();
      return HttpServerResponse.jsonUnsafe(bridge.status(), { headers: NO_STORE });
    }),
  );

const statusRoute = (bridge: TestPilotBridge) =>
  route(
    "GET",
    `${PREFIX}/status`,
    AuthOrchestrationReadScope,
    Effect.suspend(() => json(TestPilotStatus, bridge.status())),
  );

/**
 * The client's motion JPEG, with its token added here: the page never talks to the game. The
 * upstream request ends when the page stops reading.
 */
const streamRoute = (bridge: TestPilotBridge) =>
  route(
    "GET",
    `${PREFIX}/stream`,
    AuthOrchestrationReadScope,
    directOnly(
      Effect.gen(function* () {
        const params = searchParams(yield* HttpServerRequest.HttpServerRequest);
        const instance = params.get("instance") ?? "";
        const fps = intParam(params, "fps", 30, 1, 30);
        const width = intParam(params, "width", DEFAULT_WIDTH, 64, 1280);
        const opened = yield* Effect.promise(() =>
          bridge.instances.openStream(instance, fps, width),
        );
        if (opened === null) return notRunning();
        const body = opened.response.body!;
        return HttpServerResponse.stream(
          Stream.fromReadableStream({ evaluate: () => body, onError: (cause) => cause }).pipe(
            Stream.ensuring(Effect.sync(opened.close)),
          ),
          {
            contentType: opened.response.headers.get("content-type") ?? "multipart/x-mixed-replace",
            headers: { "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
          },
        );
      }),
    ),
  );

/** One frame from a local client, for when its stream dropped. */
const frameRoute = (bridge: TestPilotBridge) =>
  route(
    "GET",
    `${PREFIX}/frame`,
    AuthOrchestrationReadScope,
    directOnly(
      Effect.gen(function* () {
        const params = searchParams(yield* HttpServerRequest.HttpServerRequest);
        const width = intParam(params, "width", DEFAULT_WIDTH, 64, 1280);
        const bytes = yield* Effect.promise(async () => {
          const response = await bridge.instances
            .request(params.get("instance") ?? "", `/frame?width=${width}`, {
              signal: AbortSignal.timeout(5_000),
            })
            ?.catch(() => null);
          if (response === undefined || response === null || !response.ok) return null;
          const frame = new Uint8Array(await response.arrayBuffer());
          return frame.byteLength > MAX_FRAME_BYTES ? null : frame;
        });
        return bytes === null ? notRunning() : jpeg(bytes);
      }),
    ),
  );

/** A teammate's client as the backend relays it: the latest frame, at most 10 seconds old. */
const remoteFrameRoute = (bridge: TestPilotBridge) =>
  route(
    "GET",
    `${PREFIX}/remote-frame`,
    AuthOrchestrationReadScope,
    directOnly(
      Effect.gen(function* () {
        const account =
          searchParams(yield* HttpServerRequest.HttpServerRequest).get("account") ?? "";
        if (!UUID.test(account))
          return problem(400, "codeitoris.bad-request", "Name an account UUID.");
        const outcome = yield* Effect.promise(() => bridge.remoteFrame(account));
        if (typeof outcome !== "number") return jpeg(outcome);
        switch (outcome) {
          case 401:
            return problem(
              401,
              "codeitoris.signed-out",
              "Sign in to the Conditoris backend first.",
            );
          case 403:
            return problem(403, "codeitoris.forbidden", "You may not watch this client.");
          case 404:
            return problem(
              404,
              "codeitoris.no-frame",
              "No frame from this client in the last 10 seconds.",
            );
          default:
            return problem(
              502,
              "codeitoris.backend-unreachable",
              "The backend did not send the frame.",
            );
        }
      }),
    ),
  );

/** `/api/conditoris/testpilot/*`: first-run steps, this machine's clients and their video. */
export const routes = Layer.unwrap(
  Effect.gen(function* () {
    const { bridge } = yield* TestPilotService;
    const connection = yield* CodeitorisConnection;
    return Layer.mergeAll(
      statusRoute(bridge),
      startStep(bridge, "/launcher/install", () => bridge.setup.installLauncher()),
      cancelStep(bridge, "/launcher/install/cancel", "launcher"),
      startStep(bridge, "/prism/check", () => bridge.setup.checkPrism()),
      startStep(bridge, "/prism/install", () => bridge.setup.installPrism()),
      cancelStep(bridge, "/prism/install/cancel", "install"),
      startStep(bridge, "/sign-in", () => bridge.setup.startSignIn()),
      cancelStep(bridge, "/sign-in/cancel", "sign-in"),
      startStep(bridge, "/accounts/refresh", () => bridge.setup.refreshAccounts()),
      streamRoute(bridge),
      frameRoute(bridge),
      remoteFrameRoute(bridge),
    ).pipe(HttpRouter.provideRequest(Layer.succeed(CodeitorisConnection, connection)));
  }),
);
