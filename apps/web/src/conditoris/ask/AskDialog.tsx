/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AskAnswerView, AskSourceView } from "@conditoris/client/ask";
import type { ProjectView } from "@conditoris/client/memory";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type RefObject, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { loadCatalogProjects, memberAccess } from "../memberAccess";
import { messageOf, useBackendData } from "../useBackendData";
import { askApi } from "./askApi";
import {
  type AskProblem,
  askProblem,
  catalogueProjectOf,
  followUpProject,
  sourceLabel,
  sourceTarget,
} from "./askModel";
import { useAskShortcut } from "./askShortcut";
import { useAskStore } from "./askStore";

const ALL = "all";

type AskResult =
  | { readonly kind: "idle" }
  | { readonly kind: "asking" }
  | { readonly kind: "answered"; readonly answer: AskAnswerView }
  | { readonly kind: "failed"; readonly problem: AskProblem };

const projectLabel = (projects: ReadonlyArray<ProjectView>, slug: string | null) =>
  slug === null || slug === ALL
    ? "All projects"
    : (projects.find((project) => project.slug === slug)?.displayName ?? slug);

function Source({
  source,
  onClose,
}: {
  readonly source: AskSourceView;
  readonly onClose: () => void;
}) {
  const navigate = useNavigate();
  const target = sourceTarget(source);
  const label = sourceLabel(source);
  if (target.kind === "learning" || target.kind === "skill") {
    return (
      <Button
        variant="link"
        size="xs"
        className="-ms-2"
        onClick={() => {
          onClose();
          void (target.kind === "learning"
            ? navigate({ to: "/learnings", search: { learning: target.id } })
            : navigate({ to: "/skills", search: { skill: target.id } }));
        }}
      >
        {label}
      </Button>
    );
  }
  if (target.kind === "web") {
    return (
      <Button
        variant="link"
        size="xs"
        className="-ms-2"
        render={<a href={target.url} target="_blank" rel="noreferrer" />}
      >
        {label}
      </Button>
    );
  }
  return <span className="text-sm">{label}</span>;
}

function Answer({
  answer,
  onClose,
}: {
  readonly answer: AskAnswerView;
  readonly onClose: () => void;
}) {
  return (
    <section aria-label="Answer" aria-live="polite" className="flex flex-col gap-3">
      {/* Raw HTML stays escaped: the answer quotes learnings that any member can write. */}
      <ChatMarkdown text={answer.answer} cwd={undefined} isStreaming={false} parseRawHtml={false} />
      {answer.sources.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          Nothing Codeitoris knows answered this, so there are no sources.
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">From</span>
          <ul className="flex flex-col items-start gap-1">
            {answer.sources.map((source) => (
              <li key={`${source.kind}:${source.id}`}>
                <Source source={source} onClose={onClose} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Problem({
  problem,
  onRetry,
  onAskAll,
}: {
  readonly problem: AskProblem;
  readonly onRetry: () => void;
  readonly onAskAll: () => void;
}) {
  return (
    <Alert variant={problem.tone} role="status">
      <AlertTitle>{problem.title}</AlertTitle>
      <AlertDescription>{problem.description}</AlertDescription>
      {problem.next === "retry" || problem.next === "all-projects" ? (
        <AlertAction>
          <Button
            size="compact"
            variant="outline"
            onClick={problem.next === "retry" ? onRetry : onAskAll}
          >
            {problem.next === "retry" ? "Try again" : "Ask about all projects"}
          </Button>
        </AlertAction>
      ) : null}
    </Alert>
  );
}

/** Opens a draft in a local project of the answer's project, with the follow-up prompt in it. */
function useContinueInChat(
  answer: AskAnswerView | null,
  repoProjects: ReadonlyMap<string, string>,
) {
  const { activeThread, activeDraftThread, handleNewThread } = useHandleNewThread();
  const localProjects = useProjects();
  const active = activeThread ?? activeDraftThread;
  const activeKey =
    active == null
      ? null
      : scopedProjectKey(scopeProjectRef(active.environmentId, active.projectId));
  const candidates = localProjects
    .filter((project) => project.isScratch !== true)
    .map((project) => ({
      key: scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      repositoryIdentity: project.repositoryIdentity,
      project,
    }));
  const activeProject = candidates.find((candidate) => candidate.key === activeKey) ?? null;
  const target =
    answer === null
      ? null
      : followUpProject(candidates, activeKey, answer.followUp.project ?? null, repoProjects);

  const start = (onStarted: () => void, onFailed: (message: string) => void) => {
    if (answer === null || target === null) return;
    const prompt = answer.followUp.prompt;
    const ref = scopeProjectRef(target.project.environmentId, target.project.id);
    handleNewThread(ref, { prompt }).then(
      (opened) => {
        if (opened === null) {
          onFailed("Codeitoris could not open a new chat.");
          return;
        }
        onStarted();
        const drafts = useComposerDraftStore.getState();
        if (drafts.getComposerDraft(opened.draftId)?.prompt === prompt) return;
        // An existing draft in that project keeps its text, so the follow-up waits on a choice.
        const id = toastManager.add({
          type: "info",
          title: "Your draft was kept",
          description: `The chat in ${target.project.title} already had text in it.`,
          timeout: 0,
          actionProps: {
            children: "Replace it with the follow-up",
            onClick: () => {
              toastManager.close(id);
              useComposerDraftStore.getState().setPrompt(opened.draftId, prompt);
            },
          },
        });
      },
      (error: unknown) => onFailed(messageOf(error)),
    );
  };

  return {
    openProject: catalogueProjectOf(activeProject?.repositoryIdentity, repoProjects),
    target: target?.project ?? null,
    start,
  };
}

function AskForm({
  inputRef,
  onClose,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onClose: () => void;
}) {
  const catalogue = useBackendData(null, loadCatalogProjects);
  const projects = catalogue.state.kind === "loaded" ? catalogue.state.data : [];
  const repoProjects = memberAccess([], projects).repoProjects;
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult>({ kind: "idle" });
  const [continueError, setContinueError] = useState<string | null>(null);
  const generation = useRef(0);
  const answer = result.kind === "answered" ? result.answer : null;
  const chat = useContinueInChat(answer, repoProjects);
  const project = picked ?? chat.openProject ?? ALL;

  const ask = (scope: string) => {
    const text = question.trim();
    if (text === "") return;
    const current = ++generation.current;
    setResult({ kind: "asking" });
    setContinueError(null);
    askApi.ask(scope === ALL ? { question: text } : { question: text, project: scope }).then(
      (answered) => {
        if (current === generation.current) setResult({ kind: "answered", answer: answered });
      },
      (error: unknown) => {
        if (current === generation.current) {
          setResult({ kind: "failed", problem: askProblem(error, scope === ALL ? null : scope) });
        }
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(project);
  };

  return (
    <>
      <DialogPanel>
        <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
          <Input
            ref={inputRef}
            aria-label="Question"
            placeholder="Ask anything about your projects"
            value={question}
            onChange={(event) => setQuestion(event.currentTarget.value)}
          />
          <Select
            value={project}
            onValueChange={(value) => {
              if (value !== null) setPicked(value);
            }}
          >
            <SelectTrigger aria-label="Project" className="sm:w-44">
              <SelectValue>{projectLabel(projects, project)}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value={ALL}>All projects</SelectItem>
              {projects.map((option) => (
                <SelectItem key={option.slug} value={option.slug}>
                  {option.displayName}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <Button type="submit" disabled={result.kind === "asking" || question.trim() === ""}>
            Ask
          </Button>
        </form>
        {result.kind === "asking" ? (
          <div role="status" className="flex items-center gap-2 text-muted-foreground text-sm">
            <Spinner />
            Looking it up
          </div>
        ) : null}
        {result.kind === "failed" ? (
          <Problem
            problem={result.problem}
            onRetry={() => ask(project)}
            onAskAll={() => {
              setPicked(ALL);
              ask(ALL);
            }}
          />
        ) : null}
        {answer === null ? null : <Answer answer={answer} onClose={onClose} />}
      </DialogPanel>
      {answer === null ? null : (
        <DialogFooter className="sm:items-center sm:justify-between">
          <p role="status" className="text-muted-foreground text-xs">
            {continueError ??
              (chat.target === null
                ? `No project on this machine belongs to ${projectLabel(projects, answer.followUp.project ?? null)}, so a chat about it has nowhere to start.`
                : null)}
          </p>
          {chat.target === null ? null : (
            <Button onClick={() => chat.start(onClose, setContinueError)}>
              Continue in a new chat
            </Button>
          )}
        </DialogFooter>
      )}
    </>
  );
}

function SignInNeeded({ onClose }: { readonly onClose: () => void }) {
  return (
    <DialogPanel>
      <Alert variant="info">
        <AlertTitle>Sign in to ask</AlertTitle>
        <AlertDescription>
          Answers come from your team's Conditoris backend, and this machine is not signed in to
          one.
        </AlertDescription>
        <AlertAction>
          <Button
            size="compact"
            variant="outline"
            render={<Link to="/codeitoris" />}
            onClick={onClose}
          >
            Open Codeitoris settings
          </Button>
        </AlertAction>
      </Alert>
    </DialogPanel>
  );
}

function AskBody({
  inputRef,
  onClose,
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onClose: () => void;
}) {
  const account = useCodeitorisStatusStore((state) => state.status?.account.state ?? null);
  if (account !== null && account !== "signed-in") return <SignInNeeded onClose={onClose} />;
  return <AskForm inputRef={inputRef} onClose={onClose} />;
}

/**
 * The ask dialog: a quick question about any project the member can view, answered from memory,
 * the catalogue and the state briefs without starting a session. Mounted once, with its shortcut.
 */
export function AskDialog() {
  useAskShortcut();
  const open = useAskStore((state) => state.open);
  const setOpen = useAskStore((state) => state.setOpen);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = () => setOpen(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPopup className="max-w-2xl" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>Ask about your projects</DialogTitle>
          <DialogDescription>
            Answers come from learnings, the catalogue and the state briefs. No session is started.
          </DialogDescription>
        </DialogHeader>
        <AskBody inputRef={inputRef} onClose={close} />
      </DialogPopup>
    </Dialog>
  );
}
