import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";

const SESSION_TOKEN_SECRET = "codeitoris-backend-session";
const SETTINGS_FILE = "codeitoris.json";

// Kept out of settings.json: its schema is upstream's contract, which the fork does not patch.
const StoredSettings = Schema.Struct({ backendUrl: Schema.NullOr(Schema.String) });
const decodeStoredSettings = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredSettings));
const encodeStoredSettings = Schema.encodeEffect(Schema.fromJsonString(StoredSettings));

export class CodeitorisStoreError extends Schema.TaggedError<CodeitorisStoreError>()(
  "CodeitorisStoreError",
  { operation: Schema.String, cause: Schema.Defect() },
) {
  override get message(): string {
    return `Codeitoris could not ${this.operation}.`;
  }
}

/** The backend address this environment talks to, and its backend session token. */
export class CodeitorisStore extends Context.Service<
  CodeitorisStore,
  {
    readonly readBackendUrl: Effect.Effect<string | null, CodeitorisStoreError>;
    readonly writeBackendUrl: (url: string | null) => Effect.Effect<void, CodeitorisStoreError>;
    readonly readToken: Effect.Effect<string | null, CodeitorisStoreError>;
    readonly writeToken: (token: string | null) => Effect.Effect<void, CodeitorisStoreError>;
  }
>()("t3/conditoris/CodeitorisStore") {}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const settingsPath = path.join(config.stateDir, SETTINGS_FILE);

  const readBackendUrl = fileSystem.readFileString(settingsPath).pipe(
    Effect.flatMap(decodeStoredSettings),
    Effect.map((stored) => stored.backendUrl),
    Effect.catchIf(
      (error) => error._tag === "PlatformError" && error.reason._tag === "NotFound",
      () => Effect.succeed(null),
    ),
    Effect.mapError((cause) => new CodeitorisStoreError({ operation: "read its settings", cause })),
  );

  const writeBackendUrl = (backendUrl: string | null) =>
    encodeStoredSettings({ backendUrl }).pipe(
      Effect.flatMap((contents) =>
        writeFileStringAtomically({ filePath: settingsPath, contents: `${contents}\n` }),
      ),
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
      Effect.mapError(
        (cause) => new CodeitorisStoreError({ operation: "save its settings", cause }),
      ),
    );

  const readToken = secrets.get(SESSION_TOKEN_SECRET).pipe(
    Effect.map(Option.match({ onNone: () => null, onSome: (bytes) => textDecoder.decode(bytes) })),
    Effect.mapError(
      (cause) => new CodeitorisStoreError({ operation: "read its backend session", cause }),
    ),
  );

  const writeToken = (token: string | null) =>
    (token === null
      ? secrets.remove(SESSION_TOKEN_SECRET)
      : secrets.set(SESSION_TOKEN_SECRET, textEncoder.encode(token))
    ).pipe(
      Effect.mapError(
        (cause) => new CodeitorisStoreError({ operation: "save its backend session", cause }),
      ),
    );

  return CodeitorisStore.of({ readBackendUrl, writeBackendUrl, readToken, writeToken });
});

export const layer = Layer.effect(CodeitorisStore, make);

/** In memory, for tests. */
export const layerMemory = (initial: { backendUrl?: string | null; token?: string | null } = {}) =>
  Layer.effect(
    CodeitorisStore,
    Effect.gen(function* () {
      const backendUrl = yield* Ref.make(initial.backendUrl ?? null);
      const token = yield* Ref.make(initial.token ?? null);
      return CodeitorisStore.of({
        readBackendUrl: Ref.get(backendUrl),
        writeBackendUrl: Effect.fn("CodeitorisStore.writeBackendUrl")((url) =>
          Ref.set(backendUrl, url),
        ),
        readToken: Ref.get(token),
        writeToken: Effect.fn("CodeitorisStore.writeToken")((next) => Ref.set(token, next)),
      });
    }),
  );
