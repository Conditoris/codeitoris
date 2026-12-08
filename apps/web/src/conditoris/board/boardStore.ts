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

let loading: Promise<void> | null = null;

export const useBoardStore = create<BoardState>()((set, get) => ({
  board: null,
  loadedAt: null,
  loadError: null,
  feed: "off",
  changes: {},
  load: () => {
    if (loading !== null) return loading;
    const request = boardApi.board().then(
      (board) => set({ board, loadedAt: new Date().toISOString(), loadError: null }),
      (error: unknown) =>
        set({ loadError: error instanceof Error ? error.message : String(error) }),
    );
    loading = request.finally(() => {
      loading = null;
    });
    return loading;
  },
  setFeed: (feed) => set({ feed }),
  apply: (event, data) => {
    const board = get().board;
    const bump = (taskId: string) => ({
      changes: { ...get().changes, [taskId]: (get().changes[taskId] ?? 0) + 1 },
    });
    switch (event) {
      case BOARD_EVENT.task: {
        const row = decodeRow(data);
        if (Option.isSome(row) && board !== null) {
          set({ board: withTask(board, row.value), ...bump(row.value.id) });
        }
        return null;
      }
      case BOARD_EVENT.taskHidden: {
        const hidden = decodeHidden(data);
        if (Option.isSome(hidden) && board !== null) {
          set({ board: withoutTask(board, hidden.value.id), ...bump(hidden.value.id) });
        }
        return null;
      }
      case BOARD_EVENT.waiting: {
        const waiting = decodeWaiting(data);
        if (Option.isSome(waiting) && board !== null)
          set({ board: withWaiting(board, waiting.value) });
        return null;
      }
      case BOARD_EVENT.wakeCapped:
        return Option.getOrNull(decodeCapped(data));
      default:
        return null;
    }
  },
  reset: () => set({ board: null, loadedAt: null, loadError: null, feed: "off", changes: {} }),
}));
