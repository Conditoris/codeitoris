import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { WSL_SESSION_POINTER_PATH } from "@t3tools/shared/conditoris/wslSession";
import * as HostProcess from "@t3tools/shared/HostProcess";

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

const isNotFound = (error: {
  readonly _tag: string;
  readonly reason?: { readonly _tag: string };
}) => error._tag === "PlatformError" && error.reason?._tag === "NotFound";

/** The Windows server's state folder when this server runs in WSL and the desktop shared it. */
const findSharedFolder = Effect.fn("CodeitorisStore.findSharedFolder")(
  function* (pointerPath: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const folder = (yield* fileSystem.readFileString(pointerPath)).trim();
    if (folder === "" || !(yield* fileSystem.exists(folder))) return null;
    return folder;
  },
  Effect.orElseSucceed(() => null),
);

const failedTo = (operation: string) => (cause: unknown) =>
  new CodeitorisStoreError({ operation, cause });
const readFailed = failedTo("read its backend session");
const saveFailed = failedTo("save its backend session");

interface TokenFile {
  readonly get: Effect.Effect<Option.Option<Uint8Array>, CodeitorisStoreError>;
  readonly set: (value: Uint8Array) => Effect.Effect<void, CodeitorisStoreError>;
  readonly remove: Effect.Effect<void, CodeitorisStoreError>;
}

/** A secret kept as the Windows server's secret store keeps it: the raw bytes in `<name>.bin`. */
const sharedSecret = (
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  folder: string,
): TokenFile => {
  const secretPath = path.join(folder, "secrets", `${SESSION_TOKEN_SECRET}.bin`);
  return {
    get: fileSystem.readFile(secretPath).pipe(
      Effect.asSome,
      Effect.catchIf(isNotFound, () => Effect.succeed(Option.none<Uint8Array>())),
      Effect.mapError(readFailed),
    ),
    set: (value: Uint8Array) =>
      fileSystem.makeDirectory(path.dirname(secretPath), { recursive: true }).pipe(
        Effect.andThen(
          writeFileStringAtomically({
            filePath: secretPath,
            contents: textDecoder.decode(value),
          }),
        ),
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
        Effect.mapError(saveFailed),
      ),
    remove: fileSystem.remove(secretPath).pipe(
      Effect.catchIf(isNotFound, () => Effect.void),
      Effect.mapError(saveFailed),
    ),
  };
};

const makeWith = Effect.fn("CodeitorisStore.make")(function* (pointerPath: string | null) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const ownSecrets = yield* ServerSecretStore.ServerSecretStore;
  const sharedFolder = pointerPath === null ? null : yield* findSharedFolder(pointerPath);
  const folder = sharedFolder ?? config.stateDir;
  const settingsPath = path.join(folder, SETTINGS_FILE);
  const shared = sharedFolder === null ? null : sharedSecret(fileSystem, path, sharedFolder);
  const secrets: TokenFile = shared ?? {
    get: ownSecrets.get(SESSION_TOKEN_SECRET).pipe(Effect.mapError(readFailed)),
    set: (value) =>
      ownSecrets.set(SESSION_TOKEN_SECRET, value).pipe(Effect.asVoid, Effect.mapError(saveFailed)),
    remove: ownSecrets
      .remove(SESSION_TOKEN_SECRET)
      .pipe(Effect.asVoid, Effect.mapError(saveFailed)),
  };
  if (sharedFolder !== null) {
    yield* Effect.logInfo("Codeitoris shares the Windows app's backend session.", {
      folder: sharedFolder,
    });
  }

  const readBackendUrl = fileSystem.readFileString(settingsPath).pipe(
    Effect.flatMap(decodeStoredSettings),
    Effect.map((stored) => stored.backendUrl),
    Effect.catchIf(isNotFound, () => Effect.succeed(null)),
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

  const readToken = secrets.get.pipe(
    Effect.map(Option.match({ onNone: () => null, onSome: (bytes) => textDecoder.decode(bytes) })),
  );

  const writeToken = (token: string | null) =>
    token === null ? secrets.remove : secrets.set(textEncoder.encode(token));

  return CodeitorisStore.of({ readBackendUrl, writeBackendUrl, readToken, writeToken });
});

export const layer = Layer.effect(
  CodeitorisStore,
  Effect.flatMap(HostProcess.Platform, (platform) =>
    makeWith(platform === "linux" ? WSL_SESSION_POINTER_PATH : null),
  ),
);

/** For tests: a store that looks for the shared folder through `pointerPath`. */
export const layerWithPointer = (pointerPath: string) =>
  Layer.effect(CodeitorisStore, makeWith(pointerPath));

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
