import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

import type { SetupMemory, SetupRowId } from "./setupModel";

const KEY = "codeitoris:setup-step:v1";

const Stored = Schema.Record(
  Schema.String,
  Schema.Struct({ done: Schema.Array(Schema.Literals(["github", "app", "linear"])) }),
);

function readAll(): Record<string, { readonly done: ReadonlyArray<SetupRowId> }> {
  try {
    return getLocalStorageItem(KEY, Stored) ?? {};
  } catch {
    return {};
  }
}

/** What this machine remembers about the step for one backend; null before it was first shown. */
export function readSetupMemory(backendUrl: string): SetupMemory | null {
  return readAll()[backendUrl] ?? null;
}

export function writeSetupMemory(backendUrl: string, memory: SetupMemory) {
  try {
    setLocalStorageItem(KEY, { ...readAll(), [backendUrl]: memory }, Stored);
  } catch {
    // Without storage the step shows again on the next sign-in, which is harmless.
  }
}
