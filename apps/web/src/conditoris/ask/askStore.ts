import type { AskAnswerView } from "@conditoris/client/ask";
import { create } from "zustand";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { askApi } from "./askApi";
import { type AskProblem, askProblem } from "./askModel";

/** The project choice that asks about every project the member can view. */
export const ALL_PROJECTS = "all";

export type AskResult =
  | { readonly kind: "idle" }
  | { readonly kind: "asking" }
  | { readonly kind: "answered"; readonly answer: AskAnswerView }
  | { readonly kind: "failed"; readonly problem: AskProblem };

interface AskState {
  readonly dialogOpen: boolean;
  readonly setDialogOpen: (open: boolean) => void;
  readonly question: string;
  /** Changing the question drops the answer to the last one. Emptying it also drops the project. */
  readonly setQuestion: (question: string) => void;
  /** The project the person picked, or null while the open project is the default. */
  readonly pickedProject: string | null;
  readonly pickProject: (project: string) => void;
  readonly result: AskResult;
  readonly ask: (project: string) => void;
}

/**
 * The question and its answer. The header field and the dialog both show them, and they outlive
 * both, because every page mounts its own header.
 */
export const useAskStore = create<AskState>()((set, get) => {
  let generation = 0;
  return {
    dialogOpen: false,
    setDialogOpen: (dialogOpen) => set({ dialogOpen }),
    question: "",
    setQuestion: (question) => {
      generation++;
      set({ question, result: { kind: "idle" }, ...(question === "" && { pickedProject: null }) });
    },
    pickedProject: null,
    pickProject: (pickedProject) => set({ pickedProject }),
    result: { kind: "idle" },
    ask: (project) => {
      const question = get().question.trim();
      if (question === "" || get().result.kind === "asking") return;
      const current = ++generation;
      const settle = (result: AskResult) => {
        if (current === generation) set({ result });
      };
      set({ result: { kind: "asking" } });
      askApi.ask(project === ALL_PROJECTS ? { question } : { question, project }).then(
        (answer) => settle({ kind: "answered", answer }),
        (error: unknown) =>
          settle({
            kind: "failed",
            problem: askProblem(error, project === ALL_PROJECTS ? null : project),
          }),
      );
    },
  };
});

// An answer quotes what one member can view, so the next member to sign in must not find it.
useCodeitorisStatusStore.subscribe((state, previous) => {
  const signedIn = state.status?.account.state === "signed-in";
  if (!signedIn && previous.status?.account.state === "signed-in") {
    useAskStore.getState().setQuestion("");
  }
});
