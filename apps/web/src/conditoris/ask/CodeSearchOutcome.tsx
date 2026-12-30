/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";

import ChatMarkdown from "~/components/ChatMarkdown";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useThreadProjection, useThreadShell } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";

import { type CodeAnswer, codeAnswer, type CodeSearch } from "./codeSearchModel";
import type { AskForm } from "./useAskForm";

function Working({ step }: { readonly step: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-muted-foreground text-sm">
      <Spinner />
      {step}
    </div>
  );
}

const STATE_LINE: Record<Exclude<CodeAnswer["state"], "working">, string> = {
  done: "From the code",
  "needs-you": "The agent needs your answer. Open its chat to give it.",
  stopped: "The agent stopped before it finished. Its chat says why.",
};

/** The agent's answer as it writes it. The chat goes on without the bar, so leaving loses nothing. */
function AgentAnswer({
  threadRef,
  cwd,
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
  readonly onClose: () => void;
}) {
  const navigate = useNavigate();
  const shell = useThreadShell(threadRef);
  // Reading the chat before the server has made it would answer that there is none.
  const projection = useThreadProjection(shell === null ? null : threadRef)?.projection ?? null;
  const { state, text, streaming } = codeAnswer(projection, shell);
  return (
    <section aria-label="Answer" className="flex flex-col gap-3">
      {state === "working" ? (
        <Working step={shell === null ? "Starting an agent" : "Looking in the code"} />
      ) : (
        <p role="status" className="text-muted-foreground text-xs">
          {STATE_LINE[state]}
        </p>
      )}
      {text === null ? null : (
        <div className="max-h-[50vh] overflow-y-auto">
          <ChatMarkdown
            text={text}
            cwd={shell?.worktreePath ?? cwd}
            threadRef={threadRef}
            isStreaming={streaming}
            parseRawHtml={false}
          />
        </div>
      )}
      <div className="flex justify-end border-t pt-3">
        <Button
          variant={state === "needs-you" ? "default" : "outline"}
          disabled={shell === null}
          onClick={() => {
            onClose();
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(threadRef),
            });
          }}
        >
          Open the chat
        </Button>
      </div>
    </section>
  );
}

/** Looking for the answer in the code: the wait, the project to pick, the answer or the failure. */
export function CodeSearchOutcome({
  form,
  search,
  onClose,
}: {
  readonly form: AskForm;
  readonly search: CodeSearch;
  readonly onClose: () => void;
}) {
  switch (search.kind) {
    case "starting":
      return <Working step={search.step} />;
    case "pick-project":
      return (
        <section aria-label="Pick a project" className="flex flex-col gap-2">
          <p role="status" className="text-sm">
            The team's notes don't have this. Which project's code should I look in?
          </p>
          <div className="flex flex-wrap gap-2">
            {search.projects.map((project) => (
              <Button
                key={project.slug}
                size="sm"
                variant="outline"
                onClick={() => form.searchCodeIn(project.slug)}
              >
                {project.displayName}
              </Button>
            ))}
          </div>
        </section>
      );
    case "chat":
      return <AgentAnswer threadRef={search.threadRef} cwd={search.cwd} onClose={onClose} />;
    case "failed":
      return (
        <Alert variant="error" role="status">
          <AlertTitle>Could not look in the code</AlertTitle>
          <AlertDescription>{search.message}</AlertDescription>
          <AlertAction>
            <Button size="compact" variant="outline" onClick={form.searchCode}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      );
  }
}
