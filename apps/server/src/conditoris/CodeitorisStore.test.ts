import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { CodeitorisStore, layerWithPointer } from "./CodeitorisStore.ts";

const storeWith = (pointerPath: string) =>
  layerWithPointer(pointerPath).pipe(
    Layer.provideMerge(ServerSecretStore.layer),
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-codeitoris-store-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

describe("CodeitorisStore in WSL", () => {
  it.effect("keeps the session in the Windows app's folder when the desktop shared it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const windows = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-codeitoris-win-" });
      const pointer = path.join(windows, "pointer");
      yield* fileSystem.writeFileString(pointer, `${windows}\n`);

      yield* Effect.gen(function* () {
        const store = yield* CodeitorisStore;
        yield* store.writeBackendUrl("https://backend.example.com");
        yield* store.writeToken("shared-token");
        assert.strictEqual(yield* store.readToken, "shared-token");
      }).pipe(Effect.provide(storeWith(pointer)));

      assert.strictEqual(
        yield* fileSystem.readFileString(
          path.join(windows, "secrets", "codeitoris-backend-session.bin"),
        ),
        "shared-token",
      );
      assert.include(
        yield* fileSystem.readFileString(path.join(windows, "codeitoris.json")),
        "https://backend.example.com",
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("keeps its own session when there is no shared folder", () =>
    Effect.gen(function* () {
      const store = yield* CodeitorisStore;
      const config = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      yield* store.writeBackendUrl("https://backend.example.com");
      assert.isTrue(yield* fileSystem.exists(`${config.stateDir}/codeitoris.json`));
      yield* store.writeToken("own-token");
      assert.strictEqual(yield* store.readToken, "own-token");
      yield* store.writeToken(null);
      assert.isNull(yield* store.readToken);
    }).pipe(Effect.provide(storeWith("/nonexistent/codeitoris-session"))),
  );

  it.effect("keeps owed sign-outs with the secrets, not in its settings file", () =>
    Effect.gen(function* () {
      const store = yield* CodeitorisStore;
      const config = yield* ServerConfig.ServerConfig;
      const fileSystem = yield* FileSystem.FileSystem;
      const owed = [
        {
          backendUrl: "https://backend.example.com/",
          token: "owed-token",
          queuedAt: "2026-12-07T10:00:00Z",
          attempts: 0,
        },
      ];
      yield* store.writeBackendUrl("https://backend.example.com");
      yield* store.writePendingRevokes(owed);
      assert.deepStrictEqual(yield* store.readPendingRevokes, owed);
      assert.notInclude(
        yield* fileSystem.readFileString(`${config.stateDir}/codeitoris.json`),
        "owed-token",
      );
      yield* store.writePendingRevokes([]);
      assert.deepStrictEqual(yield* store.readPendingRevokes, []);
    }).pipe(Effect.provide(storeWith("/nonexistent/codeitoris-session"))),
  );

  it.effect(
    "keeps the tasks new threads join in its own state folder, read from disk each time",
    () =>
      Effect.gen(function* () {
        const store = yield* CodeitorisStore;
        const config = yield* ServerConfig.ServerConfig;
        const fileSystem = yield* FileSystem.FileSystem;
        assert.deepStrictEqual(yield* store.readThreadTasks, []);
        const tasks = [{ thread: "thread-1", taskId: "task-1", at: 1_000 }];
        yield* store.writeThreadTasks(tasks);
        assert.include(
          yield* fileSystem.readFileString(`${config.stateDir}/codeitoris-thread-tasks.json`),
          "task-1",
        );
        assert.deepStrictEqual(yield* store.readThreadTasks, tasks);
      }).pipe(Effect.provide(storeWith("/nonexistent/codeitoris-session"))),
  );
});
