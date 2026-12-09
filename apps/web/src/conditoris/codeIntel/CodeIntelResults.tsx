/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { CodeLocation } from "@conditoris/client/codeIntel";
import { XIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import type { IntelResults } from "./useCodeIntel";

function Place({
  location,
  onOpenAt,
}: {
  readonly location: CodeLocation;
  readonly onOpenAt: (path: string, line: number) => void;
}) {
  const where =
    location.path === null
      ? `${location.outside ?? "Outside this folder"}, line ${location.line}`
      : `${location.path}:${location.line}`;
  const detail = [location.kind, location.preview].filter((part) => part !== null && part !== "");
  const body = (
    <>
      <span className="min-w-0 truncate">{where}</span>
      {detail.length === 0 ? null : (
        <span className="min-w-0 truncate font-mono text-xs" data-cv-muted="">
          {detail.join(": ")}
        </span>
      )}
    </>
  );
  const path = location.path;
  return (
    <li>
      {path === null ? (
        <div className="flex min-w-0 flex-col px-3 py-1">{body}</div>
      ) : (
        <button
          type="button"
          data-cv-place=""
          className="flex w-full min-w-0 flex-col rounded-sm px-3 py-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => onOpenAt(path, location.line)}
        >
          {body}
        </button>
      )}
    </li>
  );
}

const heading = (results: IntelResults) => {
  if (results.kind === "error") return `Couldn't look up ${results.word}`;
  const noun = results.what === "definition" ? "Declarations of" : "Usages of";
  if (results.kind === "loading") return `${noun} ${results.word}`;
  const count = results.answer.locations.length;
  const more = results.answer.truncated ? "+" : "";
  return `${noun} ${results.word}, ${count}${more}`;
};

/**
 * Declarations and usages the page looked up, under the open files. An answer found by name only
 * carries the approximate marker, with the reason under it.
 */
export function CodeIntelResults({
  results,
  onOpenAt,
  onClose,
}: {
  readonly results: IntelResults;
  readonly onOpenAt: (path: string, line: number) => void;
  readonly onClose: () => void;
}) {
  const answer = results.kind === "answer" ? results.answer : null;
  return (
    <section
      aria-label="Code intelligence results"
      data-code-view=""
      data-cv-results=""
      className="flex max-h-56 shrink-0 flex-col border-t"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="flex h-8 shrink-0 items-center gap-2 px-3">
        <span className="min-w-0 truncate font-medium">{heading(results)}</span>
        {answer?.tier === "approximate" ? <span data-cv-approx="">Approximate</span> : null}
        <span className="flex-1" />
        <Button variant="ghost" size="icon-xs" aria-label="Close the results" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      {results.kind === "loading" ? (
        <div role="status" aria-label="Looking it up" className="flex justify-center py-3">
          <Spinner />
        </div>
      ) : results.kind === "error" ? (
        <p className="px-3 pb-3">{results.message}</p>
      ) : (
        <div className="min-h-0 overflow-y-auto pb-2">
          {answer !== null && answer.tier === "approximate" && answer.reason !== null ? (
            <p className="px-3 pb-1 text-xs" data-cv-muted="">
              {answer.reason}
            </p>
          ) : null}
          {answer === null || answer.locations.length === 0 ? (
            <p className="px-3 pb-1">
              {results.kind === "answer" && results.what === "references"
                ? "No usages found."
                : "No declaration found."}
            </p>
          ) : (
            <ul>
              {answer.locations.map((location) => (
                <Place
                  key={`${location.path ?? location.outside}:${location.line}:${location.column}`}
                  location={location}
                  onOpenAt={onOpenAt}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
