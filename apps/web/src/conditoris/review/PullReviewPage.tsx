/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { Link } from "@tanstack/react-router";
import { BotIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ScrollArea } from "~/components/ui/scroll-area";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";

import { ConditorisPageShell, LoadingRows, LoadProblem } from "../ConditorisPageShell";
import { holds, loadMemberAccess, type MemberAccess } from "../memberAccess";
import { StatusPill } from "../StatusPill";
import { useOpenTabs } from "../ide/openTabs";
import { type BackendData, useBackendData } from "../useBackendData";
import type { PullView, ReviewSubmission, ThreadView } from "./githubSchemas";
import { isNotFound, setupStateOfError } from "./gitHubSetup";
import { GitHubSetupNotice, useGitHubSetup } from "./GitHubSetupNotice";
import { MergeControl } from "./MergeControl";
import {
  CheckoutDiffSource,
  type DiffSource,
  type DiffState,
  GitHubDiffSource,
  useLocalCheckout,
} from "./PullDiffSource";
import { checkoutApi, type PullKey, reviewApi } from "./reviewApi";
import { type Commenting, DiffProblem, fileEntries } from "./ReviewFiles";
import { changesOf } from "./reviewTreeModel";
import { ReviewTree } from "./ReviewTree";
import { ReviewWorkspace } from "./ReviewWorkspace";
import { latestVerdicts, type NewDraftComment, pullRefLabel, pullState } from "./reviewModel";
import { useReviewDraft } from "./useReviewDraft";
import { useStartReviewSession } from "./useStartReviewSession";
import { ReviewPanel } from "./ReviewPanel";
import { ThreadCard } from "./ThreadCard";

// A reply written on GitHub reaches the backend by webhook; this keeps it within 30 seconds here.
const REFRESH_MS = 20_000;

/** Null for a pull request the backend doesn't track or the member can't see. */
const loadPull = (ref: string): Promise<PullView | null> => {
  const [owner = "", name = "", number = ""] = ref.split("/");
  return reviewApi.pull({ owner, name, number: Number(number) }).catch((cause: unknown) => {
    if (isNotFound(cause)) return null;
    throw cause;
  });
};
/** The tree listing's state as a line above the tree, or null once it is complete. */
function listingNote(diff: DiffState) {
  if (diff.kind === "failed" || diff.kind === "unreadable") return null;
  const tree = diff.kind === "loaded" ? diff.tree : { kind: "loading" as const };
  if (tree.kind === "failed") {
    return {
      kind: "failed" as const,
      message: `Couldn't list the project's files: ${tree.message}`,
    };
  }
  if (tree.kind === "loading") return { kind: "loading" as const, message: "Listing files…" };
  return tree.truncated
    ? { kind: "partial" as const, message: "GitHub listed only part of this project's files." }
    : null;
}

const loadAccess = () => loadMemberAccess().then((member) => member.access);

function repoProjectOf(access: MemberAccess | null, repo: string): string | null {
  return access?.repoProjects.get(repo.toLowerCase()) ?? null;
}

/** Why the member can't act on this repository's pull requests, or null. The backend checks too. */
function developBlocker(repo: string, accessState: BackendData<MemberAccess>): string | null {
  if (accessState.kind === "loading") return "Checking your permissions.";
  if (accessState.kind === "failed")
    return "Your permissions didn't load, so reviewing is off for now.";
  const access = accessState.data;
  const project = repoProjectOf(access, repo);
  return holds(access, "develop", project)
    ? null
    : `Reviewing needs the develop permission on ${project ?? "this repository's network"}.`;
}

const openAddProject = () => openCommandPalette({ open: "add-project" });

function AddProjectButton() {
  return (
    <Button size="compact" variant="outline" onClick={openAddProject}>
      Add project
    </Button>
  );
}

/** Where the diff came from, when that needs saying. */
function SourceNote({
  source,
  view,
  hasProject,
}: {
  readonly source: DiffSource;
  readonly view: PullView;
  readonly hasProject: boolean;
}) {
  if (source.kind === "checkout") return null;
  if (source.checkoutProblem !== null) {
    return (
      <div className="flex items-center gap-3 border-b px-4 py-2 text-muted-foreground text-xs">
        <p className="min-w-0 flex-1">
          Couldn't check out #{view.pull.number} here, so this diff comes from GitHub.{" "}
          {source.checkoutProblem}
        </p>
        {source.retryCheckout === null ? null : (
          <Button size="compact" variant="outline" onClick={source.retryCheckout}>
            Try the checkout again
          </Button>
        )}
      </div>
    );
  }
  if (hasProject) return null;
  return (
    <div className="flex items-center gap-3 border-b px-4 py-2 text-muted-foreground text-xs">
      <p className="min-w-0 flex-1">
        {view.pull.repo} isn't a project here, so this diff comes from GitHub.
      </p>
      <AddProjectButton />
    </div>
  );
}

function PullHeader({ view }: { readonly view: PullView }) {
  const { pull } = view;
  const state = pullState(pull);
  const verdicts = latestVerdicts(view.reviews);
  const dependsOn = pull.dependsOn ?? [];
  return (
    <div className="flex flex-col gap-1 border-b px-5 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <StatusPill tone={state.tone} glyph={state.glyph} label={state.label} />
        <h2 className="min-w-0 truncate font-semibold text-base">{pull.title}</h2>
      </div>
      <p className="truncate text-muted-foreground text-xs">
        by @{pull.author} · {pull.headRef} into {pull.baseRef} · head{" "}
        <span className="font-mono">{pull.headSha.slice(0, 7)}</span>
        {dependsOn.length === 0 ? "" : ` · needs ${dependsOn.join(", ")}`}
      </p>
      {verdicts.length === 0 ? null : (
        <p className="truncate text-xs">
          {verdicts.map((verdict, index) => (
            <span key={verdict.author}>
              {index === 0 ? "" : ", "}
              <span className="font-medium">@{verdict.author}</span>{" "}
              <span
                className={cn(
                  verdict.state === "APPROVED" && "text-success-foreground",
                  verdict.state === "CHANGES_REQUESTED" && "text-warning-foreground",
                  verdict.state !== "APPROVED" &&
                    verdict.state !== "CHANGES_REQUESTED" &&
                    "text-muted-foreground",
                )}
              >
                {verdict.label}
              </span>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function ReviewBody({
  pullKey,
  view,
  reload,
}: {
  readonly pullKey: PullKey;
  readonly view: PullView;
  readonly reload: () => void;
}) {
  const setup = useGitHubSetup();
  const { state: accessState, reload: reloadAccess } = useBackendData(null, loadAccess);
  const access = accessState.kind === "loaded" ? accessState.data : null;
  const checkout = useLocalCheckout(view.pull.repo);
  // Once merged, the base holds the head, so a checkout's diff would come out empty.
  const settled = view.pull.state !== "open";
  const checkoutFolder = checkout?.workspaceRoot ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes the worktree a settled pull request no longer needs.
  useEffect(() => {
    if (!settled || checkoutFolder === null) return;
    checkoutApi.remove({ folder: checkoutFolder, number: pullKey.number }).catch(() => {});
  }, [settled, checkoutFolder, pullKey.number]);
  // The commit the diff and every comment are anchored to. It moves only when the person asks.
  const [reviewedSha, setReviewedSha] = useState(view.pull.headSha);
  const [{ tabs, active }, setOpenTabs] = useOpenTabs(
    `review:${pullKey.owner}/${pullKey.name}#${pullKey.number}`,
  );
  const open = (path: string) =>
    setOpenTabs((current) => ({
      tabs: current.tabs.includes(path) ? current.tabs : [...current.tabs, path],
      active: path,
    }));
  const close = (path: string) =>
    setOpenTabs((current) => {
      const index = current.tabs.indexOf(path);
      const rest = current.tabs.filter((tab) => tab !== path);
      return {
        tabs: rest,
        active:
          current.active === path
            ? (rest[Math.min(index, rest.length - 1)] ?? null)
            : current.active,
      };
    });

  const setupView = setup.state.kind === "loaded" ? setup.state.data : null;
  const setupReady = setupView?.state === "ready";
  const cannotDevelop = developBlocker(view.pull.repo, accessState);
  const blocker =
    view.pull.state === "open"
      ? cannotDevelop
      : `This pull request is ${view.pull.state}, so it takes no more reviews.`;
  const written = useReviewDraft(pullKey, blocker === null);
  const { review } = written;
  const addDraft = (draft: NewDraftComment) =>
    written.update({ ...review, drafts: [...review.drafts, { ...draft, commitId: reviewedSha }] });
  const removeDraft = (id: string) =>
    written.update({ ...review, drafts: review.drafts.filter((draft) => draft.id !== id) });
  const actBlocked = setupReady ? cannotDevelop : "Set up GitHub first, in the review panel.";
  const project = repoProjectOf(access, view.pull.repo);
  const canMerge =
    view.pull.state === "open" && access !== null && holds(access, "deploy", project);

  // A refused call that names a setup problem, such as an expired token, shows that problem's fix.
  const guarded = <A,>(call: Promise<A>): Promise<A> =>
    call.catch((cause: unknown) => {
      if (setupStateOfError(cause) !== null) void setup.reload();
      throw cause;
    });
  const afterChange = <A,>(call: Promise<A>) =>
    guarded(call).then((result) => {
      reload();
      return result;
    });

  const renderThread = (thread: ThreadView) => (
    <ThreadCard
      thread={thread}
      actBlocked={actBlocked}
      reply={(rootCommentId, body) => afterChange(reviewApi.reply(pullKey, rootCommentId, body))}
      setResolved={(rootCommentId, resolved) =>
        afterChange(reviewApi.setResolved(pullKey, rootCommentId, resolved))
      }
    />
  );

  const render = (diff: DiffState) => {
    const entries = fileEntries(diff, view.threads);
    const changes = changesOf(entries);
    const listed = diff.kind === "loaded" && diff.tree.kind === "loaded" ? diff.tree.files : [];
    const commenting: Commenting = {
      view,
      drafts: review.drafts.filter((draft) => draft.commitId === reviewedSha),
      canComment: blocker === null && diff.kind === "loaded" && written.ready,
      renderThread,
      onAddDraft: addDraft,
      onRemoveDraft: removeDraft,
    };
    return (
      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[16rem_minmax(0,1fr)_21rem]">
        <ReviewTree
          listed={listed}
          listing={listingNote(diff)}
          entries={entries}
          changes={changes}
          selectedPath={active}
          onOpenFile={open}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {diff.kind === "loaded" ? (
            <SourceNote source={diff.source} view={view} hasProject={checkout !== null} />
          ) : null}
          {diff.kind === "loaded" && diff.partial ? (
            <p className="border-b px-4 py-2 text-muted-foreground text-xs">
              GitHub lists at most 3,000 files of a pull request, so some are missing here. See them
              all on{" "}
              <a
                className="underline"
                href={`${view.pull.url}/files`}
                target="_blank"
                rel="noreferrer"
              >
                GitHub
              </a>
              .
            </p>
          ) : null}
          {diff.kind === "failed" || diff.kind === "unreadable" ? (
            <div className="border-b p-3">
              <DiffProblem diff={diff} view={view} />
            </div>
          ) : null}
          {reviewedSha === view.pull.headSha ? null : (
            <div className="border-b p-3">
              <Alert variant="info">
                <AlertTitle>New commits were pushed</AlertTitle>
                <AlertDescription>
                  You're reading {reviewedSha.slice(0, 7)}, and your comments go against it.
                  Comments you wrote here stay listed as outdated once you switch, and you add them
                  again on the new lines.
                </AlertDescription>
                <AlertAction>
                  <Button
                    size="compact"
                    variant="outline"
                    onClick={() => setReviewedSha(view.pull.headSha)}
                  >
                    Show the new commits
                  </Button>
                </AlertAction>
              </Alert>
            </div>
          )}
          <ReviewWorkspace
            commit={reviewedSha}
            diff={diff}
            entries={entries}
            commenting={commenting}
            tabs={tabs}
            active={active}
            onSelect={(path) => setOpenTabs((current) => ({ ...current, active: path }))}
            onOpen={open}
            onClose={close}
          />
        </div>
        <aside aria-label="Review" className="flex min-h-0 flex-col border-s">
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-4">
              <LoadProblem
                state={accessState}
                what="your permissions"
                onRetry={() => void reloadAccess()}
              />
              {setup.state.kind === "loading" ? (
                <LoadingRows />
              ) : setup.state.kind === "failed" ? (
                <LoadProblem
                  state={setup.state}
                  what="your GitHub setup"
                  onRetry={() => void setup.reload()}
                />
              ) : setupReady ? null : (
                <GitHubSetupNotice
                  view={setup.state.data}
                  watching={setup.watching}
                  onWatch={setup.watch}
                  onRecheck={() => void setup.reload()}
                />
              )}
              {/* Stays mounted through a setup problem, so fixing it keeps what the member wrote. */}
              <ReviewPanel
                commitId={reviewedSha}
                review={review}
                ready={written.ready}
                saveProblem={written.problem}
                onRetrySave={written.retrySave}
                blocked={setupReady ? blocker : "Set up GitHub first, above."}
                onChange={written.update}
                onJump={(draft) => open(draft.path)}
                onRemoveDraft={removeDraft}
                preview={(submission: ReviewSubmission) =>
                  guarded(reviewApi.preview(pullKey, submission))
                }
                submit={(submission: ReviewSubmission) =>
                  afterChange(reviewApi.submit(pullKey, submission))
                }
                onSubmitted={written.clear}
              />
              {canMerge ? (
                <section
                  aria-labelledby="review-merge"
                  className="flex flex-col gap-2 border-t pt-4"
                >
                  <h3 id="review-merge" className="font-semibold text-sm">
                    Merge
                  </h3>
                  <p className="text-muted-foreground text-xs">
                    Goes through branch protection with no bypass: required reviews and checks
                    apply.
                  </p>
                  <div>
                    <MergeControl
                      pull={view.pull}
                      merge={(sha) => afterChange(reviewApi.merge(pullKey, sha))}
                    />
                  </div>
                </section>
              ) : null}
            </div>
          </ScrollArea>
        </aside>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PullHeader view={view} />
      {checkout !== null && !settled ? (
        <CheckoutDiffSource
          project={checkout}
          pullKey={pullKey}
          repo={view.pull.repo}
          baseRef={view.pull.baseRef}
          commit={reviewedSha}
        >
          {render}
        </CheckoutDiffSource>
      ) : (
        <GitHubDiffSource pullKey={pullKey} commit={reviewedSha}>
          {render}
        </GitHubDiffSource>
      )}
    </div>
  );
}

/** Opens an agent in the review role on the head the member is reading. */
function StartReviewButton({
  pullKey,
  headSha,
}: {
  readonly pullKey: PullKey;
  readonly headSha: string;
}) {
  const start = useStartReviewSession(pullKey);
  const [busy, setBusy] = useState(false);
  if (start === null) {
    return (
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        An agent review needs {pullKey.name} as a project.
        <AddProjectButton />
      </span>
    );
  }
  const onClick = () => {
    setBusy(true);
    start(pullKey, headSha)
      .catch((cause: unknown) =>
        toastManager.add({
          type: "error",
          title: "Could not start a review session",
          description: cause instanceof Error ? cause.message : String(cause),
        }),
      )
      .finally(() => setBusy(false));
  };
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={onClick}>
      <BotIcon />
      Review with an agent
    </Button>
  );
}

/**
 * The review session for one pull request, laid out like the IDE: the project at the reviewed head
 * as a tree with the changes marked, files in tabs with GitHub's threads on their lines, and the
 * member's review, posted to GitHub as them. See plan 7.6.
 */
export function PullReviewPage({ pullKey }: { readonly pullKey: PullKey | null }) {
  const ref = pullKey === null ? "" : `${pullKey.owner}/${pullKey.name}/${pullKey.number}`;
  const { state, reload } = useBackendData(ref, loadPull);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the backend, which has no review stream yet.
  useEffect(() => {
    if (pullKey === null) return;
    const interval = window.setInterval(() => void reload(), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [pullKey, reload]);

  const title = pullKey === null ? "Review" : pullRefLabel(pullKey);
  const view = state.kind === "loaded" ? state.data : null;
  return (
    <ConditorisPageShell
      area="review"
      title={title}
      actions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" render={<Link to="/reviews" />}>
            All reviews
          </Button>
          {view === null || pullKey === null || view.pull.state !== "open" ? null : (
            <StartReviewButton pullKey={pullKey} headSha={view.pull.headSha} />
          )}
          {view === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              render={<a href={view.pull.url} target="_blank" rel="noreferrer" />}
            >
              <ExternalLinkIcon />
              GitHub
            </Button>
          )}
        </div>
      }
    >
      {pullKey === null || (state.kind === "loaded" && state.data === null) ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PullRequestGlyph.pullRequest />
            </EmptyMedia>
            <EmptyTitle>No such pull request</EmptyTitle>
            <EmptyDescription>
              It isn't in a repository Codeitoris tracks, or you can't see that repository's
              network.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" render={<Link to="/reviews" />}>
              Back to reviews
            </Button>
          </EmptyContent>
        </Empty>
      ) : state.kind === "loading" ? (
        <div className="p-6">
          <LoadingRows />
        </div>
      ) : view === null ? (
        <div className="p-6">
          <LoadProblem state={state} what="the pull request" onRetry={() => void reload()} />
        </div>
      ) : (
        <>
          {state.kind !== "loaded" || state.staleBecause === null ? null : (
            <div className="px-5 pt-3">
              <LoadProblem state={state} what="the pull request" onRetry={() => void reload()} />
            </div>
          )}
          <ReviewBody key={ref} pullKey={pullKey} view={view} reload={() => void reload()} />
        </>
      )}
    </ConditorisPageShell>
  );
}
