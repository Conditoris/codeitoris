/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AskAnswerView, AskSourceView } from "@conditoris/client/ask";
import type { ProjectView } from "@conditoris/client/memory";
import { useNavigate } from "@tanstack/react-router";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";

import { type AskProblem, sourceLabel, sourceTarget } from "./askModel";
import { ALL_PROJECTS } from "./askStore";
import { CodeSearchOutcome } from "./CodeSearchOutcome";
import type { AskForm } from "./useAskForm";

export const ASK_PLACEHOLDER = "Ask anything about your projects";
export const ASK_EXPLAINED =
  "Checks the team's learnings, skills and state briefs first. If they don't have it, an agent looks in the code, and makes the change if you asked for one.";

const projectLabel = (projects: ReadonlyArray<ProjectView>, slug: string | null) =>
  slug === null || slug === ALL_PROJECTS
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
      {answer.sources.length === 0 ? null : (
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

export function ProjectSelect({
  form,
  className,
}: {
  readonly form: AskForm;
  readonly className?: string;
}) {
  return (
    <Select
      value={form.project}
      onValueChange={(value) => {
        if (value !== null) form.pickProject(value);
      }}
    >
      <SelectTrigger aria-label="Project" className={className}>
        <SelectValue>{projectLabel(form.projects, form.project)}</SelectValue>
      </SelectTrigger>
      <SelectPopup>
        <SelectItem value={ALL_PROJECTS}>All projects</SelectItem>
        {form.projects.map((option) => (
          <SelectItem key={option.slug} value={option.slug}>
            {option.displayName}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** What came of the question: the wait, the refusal or the answer. */
export function AskOutcome({
  form,
  onClose,
}: {
  readonly form: AskForm;
  readonly onClose: () => void;
}) {
  switch (form.result.kind) {
    case "idle":
      return null;
    case "asking":
      return (
        <div role="status" className="flex items-center gap-2 text-muted-foreground text-sm">
          <Spinner />
          Checking the team's notes
        </div>
      );
    case "failed":
      return <Problem problem={form.result.problem} onRetry={form.ask} onAskAll={form.askAll} />;
    case "code":
      return <CodeSearchOutcome form={form} search={form.result.search} onClose={onClose} />;
    case "answered":
      return <Answer answer={form.result.answer} onClose={onClose} />;
  }
}

/** The way from an answer to a chat about it. The dialog's footer and the popover lay it out. */
export function FollowUp({
  form,
  answer,
  onClose,
}: {
  readonly form: AskForm;
  readonly answer: AskAnswerView;
  readonly onClose: () => void;
}) {
  return (
    <>
      <p role="status" className="text-muted-foreground text-xs">
        {form.continueError ??
          (form.continueIn === null && form.projectsKnown
            ? `No project on this machine belongs to ${projectLabel(form.projects, answer.followUp.project ?? null)}, so a chat about it has nowhere to start.`
            : null)}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" onClick={form.searchCode}>
          Look in the code
        </Button>
        {form.continueIn === null ? null : (
          <Button onClick={() => form.continueInChat(onClose)}>Continue in a new chat</Button>
        )}
      </div>
    </>
  );
}
