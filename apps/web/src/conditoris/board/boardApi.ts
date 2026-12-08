import {
  AgentSessionView,
  BoardView,
  TaskDetailView,
  TaskMessageView,
  TaskRowView,
} from "@conditoris/client/board";
import * as Schema from "effect/Schema";

import { decodeWith, proxied, send } from "../codeitorisApi";

const decodeBoard = decodeWith(Schema.decodeUnknownSync(BoardView));
const decodeDetail = decodeWith(Schema.decodeUnknownSync(TaskDetailView));
const decodeRow = decodeWith(Schema.decodeUnknownSync(TaskRowView));
const decodeSessions = decodeWith(Schema.decodeUnknownSync(Schema.Array(AgentSessionView)));
const decodeMessages = decodeWith(Schema.decodeUnknownSync(Schema.Array(TaskMessageView)));

const id = (value: string) => encodeURIComponent(value);
// The server's CORS policy allows only GET and POST, so the proxy reads the method from the query.
const patch = (path: string, body: unknown) =>
  send("POST", proxied(path), body, { method: "PATCH" });

/** The backend's board, task and session routes, through this environment's proxy. */
export const boardApi = {
  board: () => send("GET", proxied("/board")).then(decodeBoard),
  task: (taskId: string) => send("GET", proxied(`/tasks/${id(taskId)}`)).then(decodeDetail),
  renameTask: (taskId: string, title: string) =>
    patch(`/tasks/${id(taskId)}`, { title }).then(decodeRow),
  answerQuestion: (questionId: string, text: string) =>
    send("POST", proxied(`/tasks/questions/${id(questionId)}/answer`), { text }).then(
      () => undefined,
    ),
  /** Moves one of the viewer's own live sessions onto the task. */
  joinTask: (taskId: string, sessionId: string) =>
    send("POST", proxied(`/tasks/${id(taskId)}/sessions`), { sessionId }).then(decodeRow),
  takeHandoff: (taskId: string, handoffId: string, sessionId: string) =>
    send("POST", proxied(`/tasks/${id(taskId)}/handoffs/${id(handoffId)}/take`), {
      sessionId,
    }).then(() => undefined),
  /** Newest first, one row per recipient. */
  messages: (taskId: string) =>
    send("GET", proxied(`/tasks/${id(taskId)}/messages`)).then(decodeMessages),
  sessions: () => send("GET", proxied("/sessions")).then(decodeSessions),
  /** An empty summary hands the line back to the agent. */
  editSummary: (sessionId: string, summary: string) =>
    patch(`/sessions/${id(sessionId)}`, { summary }).then(() => undefined),
  setWakeUps: (sessionId: string, wakeUps: boolean) =>
    patch(`/sessions/${id(sessionId)}`, { wakeUps }).then(() => undefined),
};
