import {
  BOARD_EVENT,
  type BoardView,
  TaskHiddenView,
  TaskRowView,
  WaitingView,
  WakeCappedView,
} from "@conditoris/client/board";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { create } from "zustand";

import { boardApi } from "./boardApi";
import { withoutTask, withTask, withWaiting } from "./boardModel";

/** `live` while the event stream is open; `stale` after it drops, until the board reloads. */
export type FeedState = "off" | "connecting" | "live" | "stale";

const decodeRow = Schema.decodeUnknownOption(Schema.fromJsonString(TaskRowView));
const decodeHidden = Schema.decodeUnknownOption(Schema.fromJsonString(TaskHiddenView));
const decodeWaiting = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(WaitingView)));
const decodeCapped = Schema.decodeUnknownOption(Schema.fromJsonString(WakeCappedView));

interface BoardState {
  board: BoardView | null;
  /** When `board` was last read whole from the backend. */
  loadedAt: string | null;
  loadError: string | null;
  feed: FeedState;
  /** Bumped on every change to a task, so an open task view knows to read itself again. */
  changes: Readonly<Record<string, number>>;
  load: () => Promise<void>;
  setFeed: (feed: FeedState) => void;
  /** Applies one stream event. Returns a wake-up cap notice for the caller to show. */
  apply: (event: string, data: string) => WakeCappedView | null;
  reset: () => void;
}

interface BoardChange {
  readonly board: BoardView;
  readonly taskId: string | null;
}

/** Applies one board-changing stream event, or returns null when it changes nothing. */
function reduce(board: BoardView, event: string, data: string): BoardChange | null {
  switch (event) {
    case BOARD_EVENT.task: {
      const row = decodeRow(data);
      return Option.isSome(row)
        ? { board: withTask(board, row.value), taskId: row.value.id }
        : null;
    }
    case BOARD_EVENT.taskHidden: {
      const hidden = decodeHidden(data);
      return Option.isSome(hidden)
        ? { board: withoutTask(board, hidden.value.id), taskId: hidden.value.id }
        : null;
    }
    case BOARD_EVENT.waiting: {
      const waiting = decodeWaiting(data);
      return Option.isSome(waiting)
        ? { board: withWaiting(board, waiting.value), taskId: null }
        : null;
    }
    default:
      return null;
  }
}

const BOARD_EVENTS: ReadonlySet<string> = new Set([
  BOARD_EVENT.task,
  BOARD_EVENT.taskHidden,
  BOARD_EVENT.waiting,
]);
const MAX_PENDING = 1000;

let loading: Promise<void> | null = null;
// Events that arrive before the board or while it reloads. A snapshot can be older than an event
// that arrived during its request, so each snapshot gets them replayed on top, in order. Every
// change sends an event, so replaying one the snapshot already holds ends in the same state.
let pending: Array<{ readonly event: string; readonly data: string }> = [];

export const useBoardStore = create<BoardState>()((set, get) => {
  const applyAll = (
    start: BoardView,
    events: ReadonlyArray<{ readonly event: string; readonly data: string }>,
  ) => {
    let board = start;
    const changes = { ...get().changes };
    for (const { event, data } of events) {
      const change = reduce(board, event, data);
      if (change === null) continue;
      board = change.board;
      if (change.taskId !== null) changes[change.taskId] = (changes[change.taskId] ?? 0) + 1;
    }
    return { board, changes };
  };

  return {
    board: null,
    loadedAt: null,
    loadError: null,
    feed: "off",
    changes: {},
    load: () => {
      if (loading !== null) return loading;
      const request = boardApi.board().then(
        (snapshot) => {
          const replay = pending;
          pending = [];
          set({
            ...applyAll(snapshot, replay),
            loadedAt: new Date().toISOString(),
            loadError: null,
          });
        },
        (error: unknown) => {
          const board = get().board;
          if (board !== null) {
            const replay = pending;
            pending = [];
            set(applyAll(board, replay));
          }
          set({ loadError: error instanceof Error ? error.message : String(error) });
        },
      );
      loading = request.finally(() => {
        loading = null;
      });
      return loading;
    },
    setFeed: (feed) => set({ feed }),
    apply: (event, data) => {
      if (event === BOARD_EVENT.wakeCapped) return Option.getOrNull(decodeCapped(data));
      if (!BOARD_EVENTS.has(event)) return null;
      const board = get().board;
      if (board === null || loading !== null) {
        if (pending.length < MAX_PENDING) pending.push({ event, data });
        return null;
      }
      set(applyAll(board, [{ event, data }]));
      return null;
    },
    reset: () => {
      pending = [];
      set({ board: null, loadedAt: null, loadError: null, feed: "off", changes: {} });
    },
  };
});
