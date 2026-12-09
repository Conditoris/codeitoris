/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";

import { useNow } from "../board/useNow";
import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { describeAge } from "../connectionPresentation";
import { StatusPill } from "../StatusPill";
import { useBackendData } from "../useBackendData";
import type { PullSummaryView } from "./githubSchemas";
import { GitHubSetupNotice, useGitHubSetup } from "./GitHubSetupNotice";
import { reviewApi } from "./reviewApi";
import { pullKeyOf, pullState } from "./reviewModel";

// Review requests arrive by webhook, so a minute-old list is the most a person waits.
const REFRESH_MS = 30_000;

const loadWaiting = () => reviewApi.waiting();

function WaitingRow({ pull, now }: { readonly pull: PullSummaryView; readonly now: number }) {
  const key = pullKeyOf(pull);
  const state = pullState(pull);
  const details = [
    `${pull.repo}#${pull.number}`,
    `by @${pull.author}`,
    `updated ${describeAge(pull.updatedAt, now)}`,
  ];
  const dependsOn = pull.dependsOn ?? [];
  if (dependsOn.length > 0) details.push(`needs ${dependsOn.join(", ")}`);
  const body = (
    <>
      <StatusPill tone={state.tone} glyph={state.glyph} label={state.label} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sm">{pull.title}</span>
        <span className="truncate text-muted-foreground text-xs">{details.join(" · ")}</span>
      </span>
    </>
  );
  const rowClass =
    "grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 border-t px-2 py-3 last:border-b";
  if (key === null) return <li className={rowClass}>{body}</li>;
  return (
    <li>
      <Link
        to="/reviews/$owner/$name/$number"
        params={{ owner: key.owner, name: key.name, number: String(key.number) }}
        className={`${rowClass} rounded-md outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset`}
      >
        {body}
      </Link>
    </li>
  );
}

/** `onRetry` also reads the GitHub setup again, since a link removed meanwhile fails the list. */
function WaitingList({ onRetry }: { readonly onRetry: () => void }) {
  const { state, reload } = useBackendData(null, loadWaiting);
  const now = useNow();
  const retry = () => {
    onRetry();
    void reload();
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no review stream yet.
  useEffect(() => {
    const interval = window.setInterval(() => void reload(), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [reload]);

  if (state.kind === "loading") return <LoadingRows />;
  if (state.kind === "failed") {
    return <LoadProblem state={state} what="your review requests" onRetry={retry} />;
  }
  const pulls = state.data;
  return (
    <div className="flex flex-col gap-3">
      <LoadProblem state={state} what="your review requests" onRetry={retry} />
      {pulls.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PullRequestGlyph.pullRequest />
            </EmptyMedia>
            <EmptyTitle>Nothing waits for your review</EmptyTitle>
            <EmptyDescription>
              When someone asks for your review on GitHub, the pull request shows here within a few
              seconds.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <section aria-labelledby="reviews-waiting" className="flex flex-col">
          <h3 id="reviews-waiting" className="mb-1 font-semibold text-sm">
            Waiting for your review
            <span className="ms-2 font-normal text-muted-foreground">{pulls.length}</span>
          </h3>
          <ul>
            {pulls.map((pull) => (
              <WaitingRow key={`${pull.repo}#${pull.number}`} pull={pull} now={now} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Pull requests that ask the member for a review. See plan 7.6. */
export function ReviewsPage() {
  const setup = useGitHubSetup();
  const view = setup.state.kind === "loaded" ? setup.state.data : null;

  return (
    <ConditorisPageShell
      area="reviews"
      title="Reviews"
      actions={
        view?.state === "ready" && view.authorisedLogin != null ? (
          <span className="text-muted-foreground text-xs">
            Reviewing as @{view.authorisedLogin}
          </span>
        ) : null
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        <WorkspacePageContainer width="wide">
          <p className="mb-4 text-muted-foreground text-sm">
            Pull requests that ask for your review. What you submit here goes to GitHub under your
            own account.
          </p>
          {setup.state.kind === "loading" ? (
            <LoadingRows />
          ) : setup.state.kind === "failed" ? (
            <LoadProblem
              state={setup.state}
              what="your GitHub setup"
              onRetry={() => void setup.reload()}
            />
          ) : view?.state === "ready" ? (
            <WaitingList onRetry={() => void setup.reload()} />
          ) : (
            <GitHubSetupNotice
              view={setup.state.data}
              watching={setup.watching}
              onWatch={setup.watch}
              onRecheck={() => void setup.reload()}
            />
          )}
        </WorkspacePageContainer>
      </ScrollArea>
    </ConditorisPageShell>
  );
}
