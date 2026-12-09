/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";

import { StatusPill } from "../StatusPill";
import { useBackendData } from "../useBackendData";
import type { PullSummaryView } from "./githubSchemas";
import { isNotFound } from "./gitHubSetup";
import { reviewApi } from "./reviewApi";
import { parsePullRef, pullState } from "./reviewModel";

const MAX_SHOWN = 3;
const REFRESH_MS = 60_000;

/** Each ref's pull request, or null for one the backend doesn't track or the member can't see. */
const loadPulls = (refs: string) =>
  Promise.all(
    refs
      .split(",")
      .map(parsePullRef)
      .filter((key) => key !== null)
      .map((key) =>
        reviewApi.pull(key).then(
          (view): PullSummaryView | null => view.pull,
          (cause: unknown) => {
            if (isNotFound(cause)) return null;
            throw cause;
          },
        ),
      ),
  );

/**
 * A task's pull requests with their state, each opening its review page. `refs` are
 * `owner/repo#123`, as the task record holds them.
 */
export function TaskPullRequests({ refs }: { readonly refs: ReadonlyArray<string> }) {
  const key = refs.slice(0, MAX_SHOWN).join(",");
  const { state, reload } = useBackendData(key, loadPulls);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no pull request stream yet.
  useEffect(() => {
    if (key === "") return;
    const interval = window.setInterval(() => void reload(), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [key, reload]);

  if (key === "" || state.kind === "loading") return null;
  if (state.kind === "failed") {
    return (
      <span className="pt-1 text-muted-foreground text-xs">
        Couldn't load this task's pull requests: {state.message}
      </span>
    );
  }
  const pulls = state.data.filter((pull) => pull !== null);
  if (pulls.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
      {pulls.map((pull) => {
        const [owner = "", name = ""] = pull.repo.split("/");
        const status = pullState(pull);
        return (
          <Link
            key={`${pull.repo}#${pull.number}`}
            to="/reviews/$owner/$name/$number"
            params={{ owner, name, number: String(pull.number) }}
            className="inline-flex items-center gap-1.5 rounded-sm text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span>
              PR {name}#{pull.number}
            </span>
            <StatusPill tone={status.tone} glyph={status.glyph} label={status.label} />
          </Link>
        );
      })}
    </span>
  );
}
