import type { CodeLocation, HoverAnswer, LocationsAnswer } from "@conditoris/client/codeIntel";
import { useRef, useState } from "react";

import type { CodeIntelHandlers, CodeSpot } from "./codeIntelExtension";
import { describeSymbol, findDefinition, findReferences } from "./codeIntelApi";

/** What the results strip under the code shows. */
export type IntelResults =
  | { readonly kind: "loading"; readonly what: "definition" | "references"; readonly word: string }
  | {
      readonly kind: "answer";
      readonly what: "definition" | "references";
      readonly word: string;
      readonly answer: LocationsAnswer;
    }
  | { readonly kind: "error"; readonly word: string; readonly message: string };

const MAX_CACHED_HOVERS = 500;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Codeitoris could not reach this environment's server.";

const opensDirectly = (
  location: CodeLocation | undefined,
): location is CodeLocation & { path: string } => location !== undefined && location.path !== null;

/**
 * Code intelligence for the open files of a session's folder. A single exact definition in the
 * folder opens at once. Several, one outside the folder, an approximate one and references show
 * in the results strip, which stays when the definition opens in another tab.
 */
export function useCodeIntel(folder: string, onOpenAt: (path: string, line: number) => void) {
  const [results, setResults] = useState<IntelResults | null>(null);
  // Hover answers per file, then per spot, so moving the mouse back and forth asks the server
  // once. A file's answers go when its text changes, since its lines may have moved.
  const described = useRef(new Map<string, Map<string, Promise<HoverAnswer | null>>>());
  // The lookup the strip shows. A newer one, or closing the strip, cancels it.
  const lookup = useRef<AbortController | null>(null);

  const startLookup = () => {
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    return controller;
  };

  const closeResults = () => {
    lookup.current?.abort();
    lookup.current = null;
    setResults(null);
  };

  const handlersFor = (path: string): CodeIntelHandlers => {
    const request = (spot: CodeSpot) => ({
      folder,
      position: { path, line: spot.line, column: spot.column },
      word: spot.word,
    });
    const fileKey = `${folder}\0${path}`;
    const run = (
      what: "definition" | "references",
      spot: CodeSpot,
      ask: (signal: AbortSignal) => Promise<LocationsAnswer>,
      settle: (answer: LocationsAnswer) => boolean,
    ) => {
      const controller = startLookup();
      setResults({ kind: "loading", what, word: spot.word });
      ask(controller.signal).then(
        (answer) => {
          if (controller.signal.aborted) return;
          setResults(settle(answer) ? null : { kind: "answer", what, word: spot.word, answer });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setResults({ kind: "error", word: spot.word, message: messageOf(error) });
        },
      );
    };
    return {
      describe: (spot) => {
        const all = described.current;
        let cache = all.get(fileKey);
        if (cache === undefined) {
          cache = new Map();
          all.set(fileKey, cache);
        }
        const key = `${spot.line}:${spot.column}:${spot.word}`;
        let answer = cache.get(key);
        if (answer === undefined) {
          const file = cache;
          answer = describeSymbol(request(spot)).catch(() => null);
          if (file.size >= MAX_CACHED_HOVERS) file.clear();
          file.set(key, answer);
          void answer.then((value) => {
            if (value?.tier === "approximate") file.delete(key);
          });
        }
        return answer;
      },
      changed: () => {
        described.current.delete(fileKey);
      },
      goToDefinition: (spot) =>
        run(
          "definition",
          spot,
          (signal) => findDefinition(request(spot), signal),
          (answer) => {
            const [only] = answer.locations;
            if (answer.locations.length !== 1 || !opensDirectly(only)) return false;
            onOpenAt(only.path, only.line);
            return answer.tier === "exact";
          },
        ),
      findReferences: (spot) =>
        run(
          "references",
          spot,
          (signal) => findReferences(request(spot), signal),
          () => false,
        ),
    };
  };

  return { handlersFor, results, closeResults };
}
