/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { TaskRowView } from "@conditoris/client/board";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { CircleCheckIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { useProject, useThreadShell } from "~/state/entities";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { TaskPullRequests } from "../review/TaskPullRequests";
import { boardApi } from "./boardApi";
import { findTask, taskIdForThread, titleForUntitledTask, whereLine } from "./boardModel";
import { useBoardStore } from "./boardStore";
import { InlineEdit } from "./InlineEdit";

// The first prompt opens the session in the background, so the task shows a few seconds later.
const LOOKUP_FIRST_RETRY_MS = 10_000;
const LOOKUP_MAX_RETRY_MS = 5 * 60_000;
const MAX_TITLE = 120;

// Hidden for the rest of this run of the app, per thread.
const hiddenThreads = new Set<string>();
// Tasks this run already named after their chat, so two open views of one chat rename it once.
const namedTasks = new Set<string>();

function useThreadFolder(
  environmentId: EnvironmentId,
  shell: ReturnType<typeof useThreadShell>,
): string | null {
  const project = useProject(
    shell === null ? null : scopeProjectRef(environmentId, shell.projectId),
  );
  return shell?.worktreePath ?? project?.workspaceRoot ?? null;
}

function useThreadTask(
  folder: string | null,
  threadId: ThreadId,
  signedIn: boolean,
): TaskRowView | null {
  // Keyed by folder, so a thread that moves to another worktree never shows the old task.
  const [found, setFound] = useState<{ readonly folder: string; readonly taskId: string } | null>(
    null,
  );
  const [fetched, setFetched] = useState<TaskRowView | null>(null);
  const taskId = signedIn && found !== null && found.folder === folder ? found.taskId : null;
  const fromBoard = useBoardStore((state) =>
    taskId === null ? null : findTask(state.board, taskId),
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the backend which task this thread's session belongs to, retrying until the session is open.
  useEffect(() => {
    if (folder === null || !signedIn) return;
    let active = true;
    let settled = false;
    let asking = false;
    let timer: number | undefined;
    let delay = LOOKUP_FIRST_RETRY_MS;
    const retry = () => {
      timer = window.setTimeout(look, delay);
      delay = Math.min(delay * 2, LOOKUP_MAX_RETRY_MS);
    };
    const look = () => {
      if (asking) return;
      asking = true;
      window.clearTimeout(timer);
      boardApi
        .sessions()
        .finally(() => {
          asking = false;
        })
        .then(
          (sessions) => {
            if (!active) return;
            const id = taskIdForThread(sessions, folder, threadId);
            if (id === null) {
              retry();
              return;
            }
            settled = true;
            setFound({ folder, taskId: id });
            if (findTask(useBoardStore.getState().board, id) === null) {
              void boardApi.task(id).then(
                (detail) => active && setFetched(detail.task),
                () => undefined,
              );
            }
          },
          () => {
            if (active) retry();
          },
        );
    };
    // A new task of the viewer's on the board is the likely moment this chat's session got one.
    const unsubscribe = useBoardStore.subscribe((state, previous) => {
      if (settled || state.board?.mine.length === previous.board?.mine.length) return;
      delay = LOOKUP_FIRST_RETRY_MS;
      look();
    });
    look();
    return () => {
      active = false;
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [folder, threadId, signedIn]);

  return fromBoard ?? (fetched?.id === taskId ? fetched : null);
}

/**
 * Above a chat: the task its first prompt became, as the team sees it on the Board, with rename
 * for the owner and a link to the task on the Board. Every task is on the Board; there is no
 * private chat.
 */
export function ThreadTaskBanner({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const navigate = useNavigate();
  const signedIn = useCodeitorisStatusStore((state) => state.status?.account.state === "signed-in");
  const viewerId = useCodeitorisStatusStore((state) =>
    state.status?.account.state === "signed-in"
      ? (state.status.account.session?.member.id ?? null)
      : null,
  );
  const shell = useThreadShell(scopeThreadRef(environmentId, threadId));
  const folder = useThreadFolder(environmentId, shell);
  const task = useThreadTask(folder, threadId, signedIn);
  const [renaming, setRenaming] = useState(false);
  const [hidden, setHidden] = useState(() => hiddenThreads.has(threadId));
  const taskId = task?.id ?? null;
  const chatTitle = task === null ? null : titleForUntitledTask(task, viewerId, shell);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- names the backend task after the chat once the chat has its generated title.
  useEffect(() => {
    if (taskId === null || chatTitle === null || namedTasks.has(taskId)) return;
    namedTasks.add(taskId);
    boardApi.renameTask(taskId, chatTitle.slice(0, MAX_TITLE)).catch(() => {
      namedTasks.delete(taskId);
    });
  }, [taskId, chatTitle]);

  if (task === null || hidden) return null;
  const owner = task.owner.id === viewerId;

  return (
    // In the flow above the timeline, so it pushes the first message down instead of covering it.
    <div className="shrink-0 ps-(--chat-lane-inset-start) pe-(--chat-lane-inset-end)">
      <div className="mx-auto w-fit max-w-[min(48rem,calc(100%-2rem))] pt-3">
        <Alert surface="glass" size="compact" controlAlignment="first-line" role="status">
          <CircleCheckIcon className="text-primary!" />
          <AlertDescription>
            {renaming ? (
              <InlineEdit
                label="Task title"
                initial={task.title}
                maxLength={MAX_TITLE}
                save={(title) => boardApi.renameTask(task.id, title).then(() => undefined)}
                onDone={() => setRenaming(false)}
              />
            ) : (
              <div className="flex flex-col">
                <span className="text-sm text-foreground">
                  This chat is a task: <strong className="font-semibold">{task.title}</strong>
                </span>
                <span className="text-xs text-muted-foreground">
                  {whereLine(task)} · your team sees it on the Board
                </span>
                <TaskPullRequests refs={task.pullRequests ?? []} />
              </div>
            )}
          </AlertDescription>
          <AlertAction>
            {owner && !renaming ? (
              <Button size="xs" variant="link" onClick={() => setRenaming(true)}>
                Rename
              </Button>
            ) : null}
            <Button
              size="xs"
              variant="link"
              onClick={() => void navigate({ to: "/board", search: { task: task.id } })}
            >
              Open on the Board
            </Button>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label="Hide the task line"
              onClick={() => {
                hiddenThreads.add(threadId);
                setHidden(true);
              }}
            >
              <XIcon />
            </Button>
          </AlertAction>
        </Alert>
      </div>
    </div>
  );
}
