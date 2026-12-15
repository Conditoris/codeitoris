/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type {
  AgentSessionView,
  ContextEntryView,
  TaskDetailView,
  TaskMessageView,
  TaskSessionView,
} from "@conditoris/client/board";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { describeAge } from "../connectionPresentation";
import { summaryIdFromLink } from "../summaries/summaryModel";
import { boardApi } from "./boardApi";
import {
  claimedPaths,
  handoffCandidates,
  joinCandidates,
  sessionStatusLabel,
  sessionsWithSubagents,
  whereLine,
} from "./boardModel";
import { useBoardStore } from "./boardStore";
import { InlineEdit } from "./InlineEdit";
import { SessionAction } from "./SessionAction";

// The backend caps a task title at 120 characters and a summary at 500.
const MAX_TITLE = 120;
const MAX_SUMMARY = 500;

type DetailState =
  | { readonly kind: "loading" }
  | {
      readonly kind: "loaded";
      readonly detail: TaskDetailView;
      /** The board change count the detail was read at. */
      readonly revision: number;
    }
  | { readonly kind: "failed"; readonly taskId: string; readonly message: string };

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Entries({ entries }: { readonly entries: ReadonlyArray<ContextEntryView> }) {
  return (
    <ul className="flex flex-col gap-1">
      {entries.map((entry) => (
        <li key={`${entry.sessionId}:${entry.text}`} className="text-sm">
          {entry.text} <span className="text-xs text-muted-foreground">({entry.by})</span>
        </li>
      ))}
    </ul>
  );
}

/** "from summary <topic>", linking to the summary page when the link carries its id. */
function SummaryOrigin({ origin }: { readonly origin: { link: string; topic: string } }) {
  const id = summaryIdFromLink(origin.link);
  if (id === null) {
    return <span className="text-xs text-muted-foreground">from summary {origin.topic}</span>;
  }
  return (
    <span className="text-xs text-muted-foreground">
      from summary{" "}
      <Link
        to="/summaries/$summaryId"
        params={{ summaryId: id }}
        className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {origin.topic}
      </Link>
    </span>
  );
}

function SessionLine({
  session,
  viewerId,
  now,
}: {
  readonly session: TaskSessionView;
  readonly viewerId: string | null;
  readonly now: number;
}) {
  const [editing, setEditing] = useState(false);
  const own = session.memberId === viewerId;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex justify-between gap-2">
        <span className="font-medium">{own ? "You" : session.memberName}</span>
        <span className="text-right text-xs text-muted-foreground">
          {session.device} · {sessionStatusLabel(session.status)} ·{" "}
          {describeAge(session.lastSeenAt, now)}
        </span>
      </div>
      {session.fromSummary == null ? null : <SummaryOrigin origin={session.fromSummary} />}
      {editing ? (
        <InlineEdit
          label="Summary"
          initial={session.summary ?? ""}
          maxLength={MAX_SUMMARY}
          allowEmpty
          save={(summary) => boardApi.editSummary(session.id, summary)}
          onDone={() => setEditing(false)}
        />
      ) : (
        <span className="text-sm">
          {session.summary ? (
            session.summary
          ) : (
            <span className="text-muted-foreground">No summary yet.</span>
          )}
          {own ? (
            <Button variant="link" size="xs" className="ms-1" onClick={() => setEditing(true)}>
              {session.summaryEdited ? "Edit your summary" : "Write your own"}
            </Button>
          ) : null}
        </span>
      )}
    </div>
  );
}

function SubagentLine({
  session,
  now,
}: {
  readonly session: TaskSessionView;
  readonly now: number;
}) {
  return (
    <div className="ms-3 border-s ps-2 text-xs text-muted-foreground">
      Subagent · {sessionStatusLabel(session.status)} · {describeAge(session.lastSeenAt, now)}
      {session.summary ? <span className="block text-foreground">{session.summary}</span> : null}
    </div>
  );
}

// The panel shows the newest messages; the backend keeps the latest 100.
const SHOWN_MESSAGES = 20;

/** Messages the task's agents sent each other, newest first. */
function Messages({
  messages,
  sessions,
  viewerId,
  now,
}: {
  readonly messages: ReadonlyArray<TaskMessageView>;
  readonly sessions: ReadonlyArray<TaskSessionView>;
  readonly viewerId: string | null;
  readonly now: number;
}) {
  const nameOf = (sessionId: string) => {
    const session = sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined) return "a session that left";
    return session.memberId === viewerId ? "your agent" : `${session.memberName}'s agent`;
  };
  return (
    <ul className="flex flex-col gap-2">
      {messages.slice(0, SHOWN_MESSAGES).map((message) => (
        <li key={message.id} className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">
            {message.from} to {nameOf(message.toSessionId)} · {describeAge(message.sentAt, now)}
            {message.readAt == null ? " · not read yet" : ""}
          </span>
          <span className="text-sm whitespace-pre-wrap">{message.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** The selected task's sessions, shared context and claims, read again whenever the task changes. */
export function TaskDetail({
  taskId,
  viewerId,
  now,
}: {
  readonly taskId: string | null;
  readonly viewerId: string | null;
  readonly now: number;
}) {
  const changes = useBoardStore((state) => (taskId === null ? 0 : (state.changes[taskId] ?? 0)));
  const [state, setState] = useState<DetailState>({ kind: "loading" });
  const [renaming, setRenaming] = useState(false);
  const [ownSessions, setOwnSessions] = useState<ReadonlyArray<AgentSessionView>>([]);
  const [messages, setMessages] = useState<{
    readonly taskId: string;
    readonly list: ReadonlyArray<TaskMessageView>;
  } | null>(null);
  const deviceLabel = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.deviceLabel ?? null)
      : null,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the task, its messages and the viewer's sessions when it is selected and each time the board stream says it changed.
  useEffect(() => {
    if (taskId === null) return;
    let active = true;
    boardApi.sessions().then(
      (sessions) => active && setOwnSessions(sessions.filter((session) => session.mine)),
      () => undefined,
    );
    boardApi.messages(taskId).then(
      (list) => active && setMessages({ taskId, list }),
      () => undefined,
    );
    boardApi.task(taskId).then(
      (detail) => active && setState({ kind: "loaded", detail, revision: changes }),
      (error: unknown) =>
        active &&
        setState({
          kind: "failed",
          taskId,
          message: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      active = false;
    };
  }, [taskId, changes]);

  if (taskId === null) {
    return (
      <p className="px-6 py-6 text-sm text-muted-foreground">
        Pick a task to see who is on it, what they decided and which files they are changing.
      </p>
    );
  }
  const shownTaskId =
    state.kind === "loaded" ? state.detail.task.id : state.kind === "failed" ? state.taskId : null;
  if (state.kind === "loading" || shownTaskId !== taskId) {
    return (
      <div className="flex flex-col gap-3 px-6 py-6" aria-busy="true" aria-label="Loading the task">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (state.kind === "failed") {
    return (
      <p role="alert" className="px-6 py-6 text-sm text-destructive-foreground">
        {state.message}
      </p>
    );
  }

  const { task, context } = state.detail;
  const owner = task.owner.id === viewerId;
  const paths = claimedPaths(task);
  const handoffs = context.handoffs.filter((handoff) => handoff.state === "open");
  const canAct = task.canJoin && deviceLabel !== null;
  const joinWith = canAct ? joinCandidates(ownSessions, deviceLabel, task.id) : [];
  const onItHere =
    canAct &&
    ownSessions.some((session) => session.device === deviceLabel && session.taskId === task.id);
  const taskMessages = messages?.taskId === task.id ? messages.list : [];
  const hasContext =
    context.decisions.length +
      context.done.length +
      context.openQuestions.length +
      context.notes.length +
      handoffs.length >
    0;

  return (
    <div className="flex flex-col gap-5 px-6 py-6">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-muted-foreground">{whereLine(task)}</span>
        {renaming ? (
          <InlineEdit
            label="Task title"
            initial={task.title}
            maxLength={MAX_TITLE}
            save={(title) => boardApi.renameTask(task.id, title).then(() => undefined)}
            onDone={() => setRenaming(false)}
          />
        ) : (
          <h2 className="text-lg font-semibold">{task.title}</h2>
        )}
        {context.goal ? <p className="text-sm">{context.goal.text}</p> : null}
        {canAct && (joinWith.length > 0 || !onItHere) ? (
          <SessionAction
            label="Join with a chat"
            candidates={joinWith}
            whenNone="Open a chat on this machine to join this task with it."
            act={(sessionId) => boardApi.joinTask(task.id, sessionId).then(() => undefined)}
          />
        ) : null}
      </div>
      <Section title="People on it">
        {task.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No session is open on it. It picks up when someone starts one.
          </p>
        ) : (
          sessionsWithSubagents(task.sessions).map(({ session, subagents }) => (
            <div key={session.id} className="flex flex-col gap-1">
              <SessionLine session={session} viewerId={viewerId} now={now} />
              {subagents.map((subagent) => (
                <SubagentLine key={subagent.id} session={subagent} now={now} />
              ))}
            </div>
          ))
        )}
      </Section>
      {paths.length + context.touching.length > 0 ? (
        <Section title="Files being changed">
          {paths.map((path) => (
            <code key={path} className="font-mono text-xs break-all">
              {path}
            </code>
          ))}
          {context.touching.length > 0 ? <Entries entries={context.touching} /> : null}
          <span className="text-xs text-muted-foreground">
            Other agents are told before they edit these.
          </span>
        </Section>
      ) : null}
      {context.decisions.length > 0 ? (
        <Section title="Decided so far">
          <Entries entries={context.decisions} />
        </Section>
      ) : null}
      {context.openQuestions.length > 0 ? (
        <Section title="Open questions">
          <Entries entries={context.openQuestions} />
        </Section>
      ) : null}
      {handoffs.length > 0 ? (
        <Section title="Work offered to others">
          <ul className="flex flex-col gap-1">
            {handoffs.map((handoff) => (
              <li key={handoff.id} className="flex flex-col items-start gap-1 text-sm">
                <span>
                  {handoff.from}: {handoff.what}.{" "}
                  <span className="text-muted-foreground">Left to do: {handoff.left}</span>
                </span>
                {canAct ? (
                  <SessionAction
                    label="Take it"
                    candidates={handoffCandidates(ownSessions, deviceLabel, task.id, handoff)}
                    whenNone={
                      handoff.toSessionId == null
                        ? "Join the task with a chat on this machine to take it."
                        : "It is offered to one session, and that one is not yours here."
                    }
                    act={(sessionId) => boardApi.takeHandoff(task.id, handoff.id, sessionId)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {taskMessages.length > 0 ? (
        <Section title="Messages between agents">
          <Messages
            messages={taskMessages}
            sessions={task.sessions}
            viewerId={viewerId}
            now={now}
          />
        </Section>
      ) : null}
      {context.done.length > 0 ? (
        <Section title="Done">
          <Entries entries={context.done} />
        </Section>
      ) : null}
      {context.notes.length > 0 ? (
        <Section title="Notes">
          <Entries entries={context.notes} />
        </Section>
      ) : null}
      {hasContext ? null : (
        <p className="text-sm text-muted-foreground">
          The agents have not written any shared notes on this task yet.
        </p>
      )}
      {owner && !renaming ? (
        <div>
          <Button variant="link" size="xs" onClick={() => setRenaming(true)}>
            Rename task
          </Button>
        </div>
      ) : null}
    </div>
  );
}
