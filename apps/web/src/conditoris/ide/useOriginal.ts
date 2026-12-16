import { LOCAL_API_PREFIX } from "@conditoris/client/localApi";
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import { decodeWith, send } from "../codeitorisApi";

const decodeOriginal = decodeWith(
  Schema.decodeUnknownSync(Schema.Struct({ contents: Schema.String })),
);

const loadOriginal = (folder: string, path: string, ref: string) =>
  send("GET", `${LOCAL_API_PREFIX}/worktree/original`, undefined, { folder, path, ref })
    .then(decodeOriginal)
    .then((body) => body.contents);

export type Original =
  | { readonly kind: "off" }
  | { readonly kind: "loading" }
  | { readonly kind: "loaded"; readonly text: string }
  | { readonly kind: "failed"; readonly message: string };

/**
 * The file as commit `ref` has it, HEAD or the branch's base, read while `enabled`, for the
 * diff in the viewer.
 */
export function useOriginal(folder: string, path: string, ref: string, enabled: boolean): Original {
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly value: Original } | null>(
    null,
  );
  const key = `${folder}\n${path}\n${ref}`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the committed file from this environment's server when the person asks for the diff.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadOriginal(folder, path, ref).then(
      (text) => {
        if (!cancelled) setLoaded({ key, value: { kind: "loaded", text } });
      },
      (error: unknown) => {
        if (cancelled) return;
        const message =
          error instanceof Error
            ? error.message
            : "Codeitoris could not read the file's old version.";
        setLoaded({ key, value: { kind: "failed", message } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [folder, path, ref, key, enabled]);

  if (!enabled) return { kind: "off" };
  return loaded !== null && loaded.key === key ? loaded.value : { kind: "loading" };
}
