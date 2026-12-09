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
  // One hover answer per spot, so moving the mouse back and forth asks the server once.
  const described = useRef(new Map<string, Promise<HoverAnswer | null>>());

  const handlersFor = (path: string): CodeIntelHandlers => {
    const request = (spot: CodeSpot) => ({
      folder,
      position: { path, line: spot.line, column: spot.column },
      word: spot.word,
    });
    return {
      describe: (spot) => {
        const key = `${folder}\0${path}:${spot.line}:${spot.column}:${spot.word}`;
        const cache = described.current;
        let answer = cache.get(key);
        if (answer === undefined) {
          answer = describeSymbol(request(spot)).catch(() => null);
          if (cache.size >= MAX_CACHED_HOVERS) cache.clear();
          cache.set(key, answer);
          void answer.then((value) => {
            if (value?.tier === "approximate") cache.delete(key);
          });
        }
        return answer;
      },
      goToDefinition: (spot) => {
        setResults({ kind: "loading", what: "definition", word: spot.word });
        findDefinition(request(spot)).then(
          (answer) => {
            const [only] = answer.locations;
            if (answer.locations.length === 1 && opensDirectly(only))
              onOpenAt(only.path, only.line);
            const settled =
              answer.locations.length === 1 && answer.tier === "exact" && opensDirectly(only);
            setResults(
              settled ? null : { kind: "answer", what: "definition", word: spot.word, answer },
            );
          },
          (error: unknown) =>
            setResults({ kind: "error", word: spot.word, message: messageOf(error) }),
        );
      },
      findReferences: (spot) => {
        setResults({ kind: "loading", what: "references", word: spot.word });
        findReferences(request(spot)).then(
          (answer) => setResults({ kind: "answer", what: "references", word: spot.word, answer }),
          (error: unknown) =>
            setResults({ kind: "error", word: spot.word, message: messageOf(error) }),
        );
      },
    };
  };

  return { handlersFor, results, closeResults: () => setResults(null) };
}
