/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { type AgentSessionView, isSubagentSession } from "@conditoris/client/board";
import type { SummaryView } from "@conditoris/client/summaries";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { useStableCallback } from "~/hooks/useStableCallback";

import { boardApi } from "../board/boardApi";
import { sessionLabel } from "../board/boardModel";
import { SessionAction } from "../board/SessionAction";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useOpenSessionDraft } from "../ide/useOpenSessionDraft";
import { useAction } from "../useAction";
import { messageOf } from "../useBackendData";
import { summariesApi } from "./summariesApi";
import { pickStartRepos, startPrompt } from "./summaryModel";

/**
 * The viewer's own live sessions on this machine, which "Continue in a session" offers. Read when
 * the page opens and again each time the menu opens, since chats come and go. A subagent's session
 * is left out, since it works for its parent's chat.
 */
function useOwnSessionsHere() {
  const deviceLabel = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.deviceLabel ?? null)
      : null,
  );
  const [sessions, setSessions] = useState<ReadonlyArray<AgentSessionView>>([]);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useStableCallback((device: string) => {
    const current = ++generation.current;
    boardApi.sessions().then(
      (all) => {
        if (current !== generation.current) return;
        setError(null);
        setSessions(
          all
            .filter(
              (s) => s.mine && s.device === device && s.status !== "ended" && !isSubagentSession(s),
            )
            .toSorted((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt)),
        );
      },
      (cause: unknown) => {
        if (current === generation.current) setError(messageOf(cause));
      },
    );
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the viewer's sessions when the page opens, so "Continue in a session" can list them.
  useEffect(() => {
    if (deviceLabel !== null) load(deviceLabel);
    return () => {
      generation.current++;
    };
  }, [deviceLabel, load]);

  const reload = () => {
    if (deviceLabel !== null) load(deviceLabel);
  };
  return { sessions, error, reload };
}

/**
 * "Join task" while the summary's task is active and the viewer may join it, else "Start a
 * session", plus "Continue in a session". Each acts only for the viewer's own sessions.
 */
export function SummaryStartActions({ view }: { readonly view: SummaryView }) {
  const { canOpen, open } = useOpenSessionDraft();
  const own = useOwnSessionsHere();
  const action = useAction<"start" | "continue">();
  const [notice, setNotice] = useState<string | null>(null);
  const join = view.joinTask != null;

  const start = () => {
    if (action.pending !== null) return;
    setNotice(null);
    void action.run("start", async () => {
      const plan = await summariesApi.startPlan(view.id);
      const picked = pickStartRepos(
        plan.repos.map((repo) => repo.name),
        canOpen,
      );
      if (picked.kind === "none") throw new Error(picked.message);
      const problem = await open(picked.repos, startPrompt(plan, view.link, join));
      if (problem !== null)
        throw new Error(`${problem} Add it as a project, then start from here.`);
      if (picked.kind === "some") {
        setNotice(
          `Opened a chat on ${picked.repos.join(", ")}. It leaves out ${picked.leftOut.join(", ")}, because no project on this machine holds them together. Add a project folder that tracks them all to work on every one in one chat.`,
        );
      }
    });
  };

  const continueIn = async (sessionId: string) => {
    if (action.pending !== null) return;
    setNotice(null);
    const seeded = await action.run("continue", () => summariesApi.continueIn(view.id, sessionId));
    if (seeded === null) return;
    const session = own.sessions.find((candidate) => candidate.id === sessionId);
    setNotice(
      `Added to ${session === undefined ? "your session" : sessionLabel(session)}. Its agent gets the summary as a message.`,
    );
  };

  const error = action.errorFor("start") ?? action.errorFor("continue");

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-start gap-2">
        <Button size="sm" disabled={action.pending !== null} onClick={start}>
          {action.pending === "start" ? <Spinner /> : null}
          {join ? "Join task" : "Start a session"}
        </Button>
        {own.sessions.length === 0 ? null : (
          <SessionAction
            label={action.pending === "continue" ? "Adding the summary" : "Continue in a session"}
            candidates={own.sessions}
            whenNone=""
            act={continueIn}
            onOpen={own.reload}
          />
        )}
      </div>
      {join ? (
        <p className="text-muted-foreground text-xs">
          Joins "{view.joinTask?.title}" with a new chat of your own, which starts with this
          summary.
        </p>
      ) : null}
      {own.error === null ? null : (
        <p role="alert" className="text-muted-foreground text-xs">
          Couldn't read your chats for "Continue in a session": {own.error}{" "}
          <Button size="xs" variant="link" onClick={own.reload}>
            Try again
          </Button>
        </p>
      )}
      {error === null ? null : (
        <p role="alert" className="text-destructive-foreground text-sm">
          {error}
        </p>
      )}
      {notice === null ? null : (
        <p role="status" className="text-muted-foreground text-sm">
          {notice}
        </p>
      )}
    </div>
  );
}
