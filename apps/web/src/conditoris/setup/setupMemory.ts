import type { CodeitorisStatus } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

import type { SetupMemory, SetupRowId } from "./setupModel";

const KEY = "codeitoris:setup-step:v2";

const Stored = Schema.Record(
  Schema.String,
  Schema.Struct({ done: Schema.Array(Schema.Literals(["github", "app", "linear"])) }),
);

/** Whose step it is: one member on one backend. Two members sharing a machine each get their own. */
export interface SetupAccount {
  readonly backendUrl: string;
  readonly memberId: string;
}

const keyOf = ({ backendUrl, memberId }: SetupAccount) => `${backendUrl}#${memberId}`;

function readAll(): Record<string, { readonly done: ReadonlyArray<SetupRowId> }> {
  try {
    return getLocalStorageItem(KEY, Stored) ?? {};
  } catch {
    return {};
  }
}

/** What this machine remembers about the step for one member; null before it was first shown. */
export function readSetupMemory(account: SetupAccount): SetupMemory | null {
  return readAll()[keyOf(account)] ?? null;
}

export function writeSetupMemory(account: SetupAccount, memory: SetupMemory) {
  try {
    setLocalStorageItem(KEY, { ...readAll(), [keyOf(account)]: memory }, Stored);
  } catch {
    // Without storage the step shows again on the next sign-in, which is harmless.
  }
}

/** The member the step is for, once the backend has said who is signed in. */
export function setupAccountOf(status: CodeitorisStatus | null): SetupAccount | null {
  if (status === null || status.backendUrl === null || status.account.state !== "signed-in") {
    return null;
  }
  const memberId = status.account.session?.member.id;
  return memberId === undefined ? null : { backendUrl: status.backendUrl, memberId };
}
