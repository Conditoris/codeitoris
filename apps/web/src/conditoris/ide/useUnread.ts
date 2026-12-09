import type { AgentSessionView, BoardView, TaskMessageView } from "@conditoris/client/board";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

import { boardApi } from "../board/boardApi";
import { useBackendData } from "../useBackendData";

const LAST_OPENED_KEY = "codeitoris.ide.lastOpened";
const LastOpened = Schema.Record(Schema.String, Schema.String);

const loadMessages = async (key: string): Promise<ReadonlyArray<TaskMessageView>> => {
  const taskIds = key === "" ? [] : key.split("\n")[0]!.split(",");
  const lists = await Promise.all(taskIds.map((taskId) => boardApi.messages(taskId)));
  return lists.flat();
};

/** Messages to `sessionId` from another session, sent after the member last opened it. */
export function unreadCount(
  messages: ReadonlyArray<TaskMessageView>,
  sessionId: string,
  lastOpened: string | undefined,
): number {
  return messages.filter(
    (message) =>
      message.toSessionId === sessionId &&
      message.fromSessionId !== sessionId &&
      (lastOpened === undefined || message.sentAt > lastOpened),
  ).length;
}

/**
 * Teammates' messages to each of the member's sessions since they last opened it on this page.
 * Read again whenever one of the member's tasks shows new activity on the board.
 */
export function useUnread(board: BoardView | null, sessions: ReadonlyArray<AgentSessionView>) {
  const [lastOpened, setLastOpened] = useLocalStorage(LAST_OPENED_KEY, {}, LastOpened);
  const taskIds = new Set(sessions.flatMap((session) => (session.taskId ? [session.taskId] : [])));
  const tasks = (board?.mine ?? []).filter((task) => taskIds.has(task.id));
  const key =
    tasks.length === 0
      ? ""
      : `${tasks.map((task) => task.id).join(",")}\n${tasks.map((task) => task.lastActivityAt).join(",")}`;
  const { state } = useBackendData(key, loadMessages);
  const messages = state.kind === "loaded" ? state.data : [];

  const count = (sessionId: string) => unreadCount(messages, sessionId, lastOpened[sessionId]);
  const markOpened = (sessionId: string) =>
    setLastOpened((previous) => ({ ...previous, [sessionId]: new Date().toISOString() }));
  return { count, markOpened };
}
