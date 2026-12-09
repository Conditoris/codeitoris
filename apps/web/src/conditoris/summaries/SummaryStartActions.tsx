/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AgentSessionView } from "@conditoris/client/board";
import type { SummaryView } from "@conditoris/client/summaries";
import { useEffect, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { boardApi } from "../board/boardApi";
import { sessionLabel } from "../board/boardModel";
import { SessionAction } from "../board/SessionAction";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useOpenSessionDraft } from "../ide/useOpenSessionDraft";
import { useAction } from "../useAction";
import { summariesApi } from "./summariesApi";
import { startPrompt } from "./summaryModel";

/** The viewer's own live sessions on this machine, which "Continue in a session" offers. */
function useOwnSessionsHere(): ReadonlyArray<AgentSessionView> {
  const deviceLabel = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.deviceLabel ?? null)
      : null,
  );
  const [sessions, setSessions] = useState<ReadonlyArray<AgentSessionView>>([]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the viewer's sessions once, so "Continue in a session" can list them.
  useEffect(() => {
    if (deviceLabel === null) return;
    let active = true;
    boardApi.sessions().then(
      (all) =>
        active &&
        setSessions(
          all
            .filter((s) => s.mine && s.device === deviceLabel && s.status !== "ended")
            .toSorted((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)),
        ),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [deviceLabel]);
  return sessions;
}

/**
 * "Join task" while the summary's task is active and the viewer may join it, else "Start a
 * session", plus "Continue in a session". Each acts only for the viewer's own sessions.
 */
export function SummaryStartActions({ view }: { readonly view: SummaryView }) {
  const { canOpen, open } = useOpenSessionDraft();
  const ownSessions = useOwnSessionsHere();
  const action = useAction<"start">();
  const [continued, setContinued] = useState<string | null>(null);
  const join = view.joinTask != null;

  const start = () =>
    void action.run("start", async () => {
      const plan = await summariesApi.startPlan(view.id);
      const names = plan.repos.map((repo) => repo.name);
      if (names.length === 0) {
        throw new Error(
          "This summary names no repository. Open a chat in the project you want and paste the link into it.",
        );
      }
      const single = names.find((name) => canOpen([name]));
      const repos = canOpen(names) || single === undefined ? names : [single];
      const problem = await open(repos, startPrompt(plan, view.link, join));
      if (problem !== null) {
        throw new Error(`${problem} Add it as a project, then start from here.`);
      }
    });

  const continueIn = async (sessionId: string) => {
    await summariesApi.continueIn(view.id, sessionId);
    const session = ownSessions.find((candidate) => candidate.id === sessionId);
    setContinued(session === undefined ? "your session" : sessionLabel(session));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-start gap-2">
        <Button size="sm" disabled={action.pending !== null} onClick={start}>
          {action.pending === "start" ? <Spinner /> : null}
          {join ? "Join task" : "Start a session"}
        </Button>
        {ownSessions.length === 0 ? null : (
          <SessionAction
            label="Continue in a session"
            candidates={ownSessions}
            whenNone=""
            act={continueIn}
          />
        )}
      </div>
      {join ? (
        <p className="text-muted-foreground text-xs">
          Joins "{view.joinTask?.title}" with a new chat of your own, which starts with this
          summary.
        </p>
      ) : null}
      {action.errorFor("start") === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {action.errorFor("start")}
        </p>
      )}
      {continued === null ? null : (
        <p role="status" className="text-muted-foreground text-sm">
          Added to {continued}. Its agent gets the summary as a message.
        </p>
      )}
    </div>
  );
}
