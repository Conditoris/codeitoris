import { contentHashOf, type DraftFile, originalAt } from "@conditoris/client/corrections";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { describe, expect } from "vite-plus/test";

import * as ProcessRunner from "../processRunner.ts";
import { makeReviewCache, placeFile } from "./reviewOriginals.ts";

const services = ProcessRunner.layer.pipe(Layer.provideMerge(NodeServices.layer));
const WRITTEN = ["fun open() {", "  spawn()", "}", "", "fun close() {", "  despawn()", "}"];

const draftFile = (contentHash: string, path = "Portal.kt"): DraftFile => ({
  repo: "acme/shop",
  path,
  commit: null,
  contentHash,
  clean: false,
  corrections: [
    { id: "c1", kind: "replace", startLine: 5, endLine: 7, note: "Quieter.", mockup: null },
  ],
});

describe("placeFile", () => {
  effectIt.live("follows a correction the agent pushed down, using this machine's cache", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      yield* fileSystem.writeFileString(
        path.join(folder, "Portal.kt"),
        ["// added by the agent", ...WRITTEN].join("\r\n"),
      );
      const cache = yield* makeReviewCache(folder);
      yield* cache.put("session-1", [], [{ id: "c1", ...originalAt(WRITTEN, 5, 7) }]);
      const hash = yield* Effect.promise(() => contentHashOf(WRITTEN.join("\n")));
      const placed = yield* placeFile(folder, draftFile(hash), yield* cache.originals("session-1"));
      expect(placed.available).toBe(true);
      expect(placed.corrections).toEqual([
        {
          id: "c1",
          status: "placed",
          startLine: 6,
          endLine: 8,
          original: "fun close() {\n  despawn()\n}",
        },
      ]);
    }).pipe(Effect.scoped, Effect.provide(services)),
  );

  effectIt.live("answers unavailable for a file this machine lacks or one outside the folder", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      const missing = yield* placeFile(folder, draftFile("0".repeat(64)), new Map());
      const outside = yield* placeFile(
        folder,
        draftFile("0".repeat(64), "../secret.kt"),
        new Map(),
      );
      expect(missing.available).toBe(false);
      expect(outside.available).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(services)),
  );
});

describe("makeReviewCache", () => {
  effectIt.live(
    "keeps only the originals the page still lists, and forgets a delivered review",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const cache = yield* makeReviewCache(yield* fileSystem.makeTempDirectoryScoped());
        const entry = (id: string) => ({ id, code: id, before: "", after: "" });
        yield* cache.put("session-1", [], [entry("a"), entry("b")]);
        yield* cache.put("session-1", ["b"], [entry("c")]);
        expect([...(yield* cache.originals("session-1")).keys()]).toEqual(["b", "c"]);
        yield* cache.forget("session-1");
        expect((yield* cache.originals("session-1")).size).toBe(0);
      }).pipe(Effect.scoped, Effect.provide(services)),
  );
});
