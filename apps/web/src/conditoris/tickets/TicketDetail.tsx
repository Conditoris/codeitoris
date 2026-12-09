/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { FolderRepoView, TicketDetailView } from "@conditoris/client/tickets";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Checkbox } from "~/components/ui/checkbox";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";

import { codeitorisApi } from "../codeitorisApi";
import { openTrustedLink } from "../openTrustedLink";
import { messageOf, useBackendData } from "../useBackendData";
import { useTakenBranches } from "./takenBranches";
import { setTicketBranch } from "./ticketBranches";
import { ticketsApi } from "./ticketsApi";
import {
  branchNameProblem,
  freeBranchName,
  isClosed,
  initialRepos,
  orderedRepos,
  priorityLabel,
  startFailure,
  type StartTarget,
  startTarget,
  suggestedBranch,
} from "./ticketsModel";

function ErrorLine({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-destructive-foreground text-xs">
      {message}
    </p>
  );
}

/**
 * Starts a session on the ticket: the backend moves it to In Progress, then a worktree draft opens
 * in the project that holds the picked repositories, with the ticket as its first message, on Linear's branch.
 */
const loadFolderRepos = () => codeitorisApi.folderRepos();

/** Which repository each local folder holds; empty until the environment server answers. */
function useFolderRepos(): ReadonlyArray<FolderRepoView> {
  const { state } = useBackendData(null, loadFolderRepos);
  return state.kind === "loaded" ? state.data : [];
}

function StartForm({
  detail,
  onStarted,
  onStale,
}: {
  readonly detail: TicketDetailView;
  readonly onStarted: () => void;
  readonly onStale: () => void;
}) {
  const { ticket } = detail;
  const handleNewThread = useNewThreadHandler();
  const localProjects = useProjects().filter((project) => project.isScratch !== true);
  const repos = orderedRepos(detail.repos);
  const folderRepos = useFolderRepos();
  const onMachine = (name: string) => startTarget(localProjects, [name], folderRepos) !== null;
  // Projects load after the panel can open, so the default follows them until the member picks.
  const [picked, setPicked] = useState<ReadonlyArray<string> | null>(null);
  const chosen = picked ?? initialRepos(localProjects, detail.repos, folderRepos);
  const [branchDraft, setBranch] = useState(() => suggestedBranch(ticket));
  const branch = branchDraft.trim();
  // Idle, then starting until the ticket moved and the draft opened, then started for good.
  const [phase, setPhase] = useState<"idle" | "starting" | "started">("idle");
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const target = startTarget(localProjects, chosen, folderRepos);
  const taken = useTakenBranches(
    target?.project.environmentId ?? null,
    target === null ? [] : (target.repositories ?? [target.project.workspaceRoot]),
    branch,
  );
  const branchProblem = branchNameProblem(branch);
  const branchTaken = branchProblem === null && taken.has(branch);
  const alternative = branchTaken ? freeBranchName(branch, taken) : null;
  const noneOnMachine = repos.every((choice) => !onMachine(choice.name));

  const toggle = (name: string, on: boolean) => {
    const next = on ? [...chosen, name] : chosen.filter((repo) => repo !== name);
    setPicked(repos.map((repo) => repo.name).filter((repo) => next.includes(repo)));
  };

  const openDraft = async (
    { project, repositories }: StartTarget<EnvironmentProject>,
    prompt: string,
  ) => {
    const ref = scopeProjectRef(project.environmentId, project.id);
    const opened = await handleNewThread(ref, { envMode: "worktree", prompt }).catch(
      (cause: unknown) => messageOf(cause),
    );
    if (opened === null || typeof opened === "string") {
      const why = typeof opened === "string" ? ` ${opened}` : "";
      setError(
        `${ticket.key} is In Progress, but Codeitoris could not open a chat in ${project.title}.${why}`,
      );
      return;
    }
    const drafts = useComposerDraftStore.getState();
    const claim = () => {
      setTicketBranch(opened.draftId, branch);
      if (repositories !== null) {
        drafts.setDraftThreadContext(opened.draftId, { worktreeRepositories: repositories });
      }
    };
    if (drafts.getComposerDraft(opened.draftId)?.prompt === prompt) {
      claim();
      return;
    }
    // An existing draft in the project keeps its text, so the ticket waits on a choice.
    const id = toastManager.add({
      type: "info",
      title: "Your draft was kept",
      description: `The new chat in ${project.title} already had text in it.`,
      timeout: 0,
      actionProps: {
        children: `Replace it with ${ticket.key}`,
        onClick: () => {
          toastManager.close(id);
          useComposerDraftStore.getState().setPrompt(opened.draftId, prompt);
          claim();
        },
      },
    });
  };

  // The ticket moves first because the backend writes the first message as it moves it.
  const start = async () => {
    if (busy.current || phase === "started" || target === null) return;
    if (branchProblem !== null || branchTaken) return;
    busy.current = true;
    setPhase("starting");
    setError(null);
    const started = await ticketsApi.start(ticket.key).catch((cause: unknown) => {
      const failure = startFailure(cause);
      setError(failure.message);
      if (failure.stale) onStale();
      return null;
    });
    if (started === null) {
      busy.current = false;
      setPhase("idle");
      return;
    }
    onStarted();
    // Once moved, starting again would only open a second draft, so the button stays off.
    await openDraft(target, started.prompt);
    setPhase("started");
  };

  if (repos.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        The catalogue lists no repositories for {ticket.network}, so there is nowhere to start a
        session yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-medium text-sm">Repositories</legend>
        {repos.map((choice) => {
          const local = onMachine(choice.name);
          return (
            <label
              key={choice.name}
              className="flex items-center gap-2 text-sm has-disabled:cursor-not-allowed"
            >
              <Checkbox
                checked={chosen.includes(choice.name)}
                disabled={!local}
                onCheckedChange={(on) => toggle(choice.name, on === true)}
              />
              <span className={local ? undefined : "text-muted-foreground"}>{choice.name}</span>
              <span className="text-muted-foreground text-xs">
                {local
                  ? choice.mentioned
                    ? "named in the ticket"
                    : null
                  : "not a project on this machine"}
              </span>
            </label>
          );
        })}
        {noneOnMachine ? (
          <p className="text-muted-foreground text-xs">
            Add one of these repositories as a project first, then start from here.
          </p>
        ) : chosen.length > 1 && target === null ? (
          <p className="text-muted-foreground text-xs">
            No project on this machine holds all of these. Pick one, or open a project folder that
            tracks them together.
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="ticket-branch" className="font-medium text-sm">
          Branch
        </label>
        <Input
          id="ticket-branch"
          value={branchDraft}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={branchProblem !== null || branchTaken}
          onChange={(event) => setBranch(event.target.value)}
        />
        {branchProblem !== null ? (
          <p className="text-destructive-foreground text-xs">{branchProblem}</p>
        ) : branchTaken && alternative !== null && target !== null ? (
          <p className="text-muted-foreground text-xs">
            {branch} already exists in {target.project.title}. A new worktree needs a branch of its
            own in every repository.{" "}
            <button
              type="button"
              className="font-medium text-foreground underline-offset-4 hover:underline"
              onClick={() => setBranch(alternative)}
            >
              Use {alternative}
            </button>
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">
            {ticket.branch == null
              ? "Linear suggests no branch, so this is the ticket's key."
              : "The branch Linear suggests."}
          </p>
        )}
      </div>

      {detail.description == null || detail.description.trim() === "" ? (
        <p className="text-muted-foreground text-xs">
          The ticket has no description, so the first message is only its title. Add what you know
          in the chat before sending.
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Button
          className="self-start"
          disabled={phase !== "idle" || target === null || branchProblem !== null || branchTaken}
          onClick={() => void start()}
        >
          {phase === "starting" ? <Spinner /> : null}
          {phase === "started" ? "Started" : "Start session"}
        </Button>
        <p className="text-muted-foreground text-xs">
          Moves {ticket.key} to In Progress and opens a chat on a new worktree. Review the first
          message, then send it.
        </p>
        <ErrorLine message={error} />
      </div>
    </div>
  );
}

function DetailBody({
  detail,
  onStarted,
  onStale,
}: {
  readonly detail: TicketDetailView;
  readonly onStarted: () => void;
  readonly onStale: () => void;
}) {
  const { ticket } = detail;
  const priority = priorityLabel(ticket.priority);
  const facts = [ticket.state, priority, ticket.cycle, ticket.project].filter(
    (fact): fact is string => fact != null,
  );
  const url = ticket.url ?? null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">
          {ticket.key} · {ticket.network}
        </span>
        <h2 className="font-semibold text-base">{ticket.title}</h2>
        <span className="text-muted-foreground text-xs">
          {facts.join(" · ")}
          {ticket.assignee == null ? "" : `${facts.length > 0 ? " · " : ""}${ticket.assignee}`}
        </span>
        {url === null ? null : (
          <button
            type="button"
            className="self-start text-sm underline-offset-4 hover:underline"
            onClick={() =>
              void openTrustedLink(url).catch((cause: unknown) =>
                toastManager.add({ type: "error", title: messageOf(cause) }),
              )
            }
          >
            Open in Linear
          </button>
        )}
      </div>

      <section aria-labelledby="ticket-description" className="flex flex-col gap-1.5">
        <h3 id="ticket-description" className="font-semibold text-sm">
          Description
        </h3>
        {detail.description == null || detail.description.trim() === "" ? (
          <p className="text-muted-foreground text-sm">No description.</p>
        ) : (
          <p className="whitespace-pre-wrap text-sm">{detail.description}</p>
        )}
      </section>

      {detail.sessions.length === 0 && detail.pullRequests.length === 0 ? null : (
        <section aria-labelledby="ticket-linked" className="flex flex-col gap-1.5">
          <h3 id="ticket-linked" className="font-semibold text-sm">
            Already worked on
          </h3>
          <ul className="flex flex-col gap-0.5 text-sm">
            {detail.sessions.length === 0 ? null : (
              <li className="text-muted-foreground">
                {detail.sessions.length === 1 ? "1 session" : `${detail.sessions.length} sessions`}
              </li>
            )}
            {detail.pullRequests.map((pull) => (
              <li key={pull}>{pull}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="ticket-start" className="flex flex-col gap-3 border-t pt-4">
        <h3 id="ticket-start" className="font-semibold text-sm">
          Start a session
        </h3>
        {isClosed(ticket) ? (
          <p className="text-muted-foreground text-sm">
            {ticket.key} is {ticket.state ?? "closed"}, so there is nothing to start.
          </p>
        ) : (
          <StartForm detail={detail} onStarted={onStarted} onStale={onStale} />
        )}
      </section>
    </div>
  );
}

/** The selected ticket: what it asks for, and the form that starts a session on it. */
export function TicketDetail({
  ticketKey,
  onStarted,
  onClose,
}: {
  readonly ticketKey: string;
  /** The list changed: a ticket started, closed or went away. */
  readonly onStarted: () => void;
  readonly onClose: () => void;
}) {
  const { state, reload } = useBackendData(ticketKey, ticketsApi.detail);
  const refreshAll = () => {
    onStarted();
    void reload();
  };
  return (
    <aside
      aria-label="Selected ticket"
      className="flex min-h-0 w-full shrink-0 flex-col border-t bg-card lg:w-96 lg:border-t-0 lg:border-l"
    >
      <div className="flex justify-end px-3 pt-3">
        <Button size="icon-xs" variant="ghost" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-6 pb-8">
          {state.kind === "loading" ? (
            <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : state.kind === "failed" ? (
            <div className="flex flex-col gap-2">
              <ErrorLine message={state.message} />
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => void reload()}
              >
                Try again
              </Button>
            </div>
          ) : (
            <DetailBody detail={state.data} onStarted={onStarted} onStale={refreshAll} />
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
