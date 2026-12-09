import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { describe, expect } from "vite-plus/test";

import type * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import { makeReviewDelivery } from "./reviewDelivery.ts";

const view = {
  sessionId: "session-1",
  submissionId: "sub-1",
  workingDirectory: "D:/work/shop",
  thread: "thread-1",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("makeReviewDelivery", () => {
  effectIt.live("sends nothing when the author took the review back before it was picked up", () =>
    Effect.gen(function* () {
      const requests: string[] = [];
      let sent = 0;
      const fetch = async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
        if (url.includes("/claim")) return json({ code: "review.submission-changed" }, 409);
        return json({
          sessionId: "session-1",
          state: "submitted",
          submissionId: "sub-1",
          machine: "laptop",
          files: [],
        });
      };
      const threads = {
        sendToThread: () => Effect.sync(() => void sent++),
      } as unknown as ThreadManagementService.ThreadManagementService["Service"];
      const deliver = makeReviewDelivery({
        cache: null,
        threadIn: () =>
          Effect.succeed({ id: ThreadId.make("thread-1"), projectId: ProjectId.make("project-1") }),
        threads,
      });

      yield* deliver({ baseUrl: new URL("https://backend.example.com"), fetch }, view).pipe(
        Effect.provide(ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer))),
      );

      expect(sent).toBe(0);
      expect(requests).toEqual([
        "GET /v1/sessions/session-1/review",
        "POST /v1/sessions/session-1/review/claim",
      ]);
    }),
  );
});
