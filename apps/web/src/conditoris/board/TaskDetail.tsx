/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ContextEntryView, TaskDetailView, TaskSessionView } from "@conditoris/client/board";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

import { describeAge } from "../connectionPresentation";
import { boardApi } from "./boardApi";
import { claimedPaths, sessionStatusLabel, whereLine } from "./boardModel";
import { useBoardStore } from "./boardStore";
import { InlineEdit } from "./InlineEdit";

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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the task from the backend when it is selected and each time the board stream says it changed.
  useEffect(() => {
    if (taskId === null) return;
    let active = true;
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
      </div>
      <Section title="People on it">
        {task.sessions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No session is open on it. It picks up when someone starts one.
          </p>
        ) : (
          task.sessions.map((session) => (
            <SessionLine key={session.id} session={session} viewerId={viewerId} now={now} />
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
              <li key={handoff.id} className="text-sm">
                {handoff.from}: {handoff.what}.{" "}
                <span className="text-muted-foreground">Left to do: {handoff.left}</span>
              </li>
            ))}
          </ul>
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
