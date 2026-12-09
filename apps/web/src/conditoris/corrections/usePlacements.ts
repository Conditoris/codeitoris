import type { DraftFile, PlacedFileView } from "@conditoris/client/corrections";
import { useEffect, useState } from "react";

import { messageOf } from "../useBackendData";
import { correctionsApi } from "./correctionsApi";

// Agents edit files behind the page, so placements are checked again while the window is visible.
const REFRESH_MS = 5_000;

const NOTHING_TO_PLACE: Placements = { kind: "loaded", files: new Map() };

export type Placements =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | { readonly kind: "loaded"; readonly files: ReadonlyMap<string, PlacedFileView> };

/**
 * Where each correction of the draft sits in `folder` on this machine now, by the re-anchoring
 * steps of plan section 7.4. The environment server reads the files and its own cache of
 * originals, so no original code passes through the backend.
 */
export function usePlacements(
  folder: string | null,
  sessionId: string | null,
  files: ReadonlyArray<DraftFile>,
): Placements {
  const [placements, setPlacements] = useState<Placements>({ kind: "loading" });
  // `files` is a new array on every save, so the effect follows its serialized form.
  const key = JSON.stringify(files);
  const idle = folder === null || sessionId === null || files.length === 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-places the draft when it changes and while agents may be editing its files.
  useEffect(() => {
    if (folder === null || sessionId === null) return;
    const current = JSON.parse(key) as ReadonlyArray<DraftFile>;
    if (current.length === 0) return;
    let cancelled = false;
    let inFlight = false;
    const place = () => {
      if (inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      void correctionsApi
        .place({ folder, sessionId, files: current })
        .then(
          (placed) => {
            if (!cancelled) {
              setPlacements({
                kind: "loaded",
                files: new Map(placed.files.map((file) => [file.path, file])),
              });
            }
          },
          (cause: unknown) => {
            if (!cancelled) setPlacements({ kind: "failed", message: messageOf(cause) });
          },
        )
        .finally(() => {
          inFlight = false;
        });
    };
    place();
    const interval = window.setInterval(place, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [folder, sessionId, key]);

  return idle ? NOTHING_TO_PLACE : placements;
}
