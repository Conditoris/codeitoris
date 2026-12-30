/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { AskAnswerView } from "@conditoris/client/ask";
import { create } from "zustand";

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { askApi } from "./askApi";
import { type AskProblem, askProblem, notesUnavailable } from "./askModel";
import { type CodeSearch, notesAnswered } from "./codeSearchModel";

/** The project choice that asks about every project the member can view. */
export const ALL_PROJECTS = "all";

export type AskResult =
  | { readonly kind: "idle" }
  | { readonly kind: "asking" }
  | { readonly kind: "answered"; readonly answer: AskAnswerView }
  | { readonly kind: "code"; readonly search: CodeSearch }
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
  /** Asks the team's notes, and looks in the code when they don't have the answer. */
  readonly ask: (project: string) => void;
  readonly searchCode: (project: string) => void;
}

/** Looks for the answer in the code, reporting each step. It reports failures, never throws. */
export type CodeSearchRun = (
  question: string,
  project: string | null,
  report: (search: CodeSearch) => void,
) => Promise<void>;

let codeSearch: CodeSearchRun | null = null;

export function registerCodeSearch(run: CodeSearchRun): () => void {
  codeSearch = run;
  return () => {
    if (codeSearch === run) codeSearch = null;
  };
}

const namedProject = (project: string) => (project === ALL_PROJECTS ? null : project);

/**
 * The question and its answer. The header field and the dialog both show them, and they outlive
 * both, because every page mounts its own header.
 */
export const useAskStore = create<AskState>()((set, get) => {
  let generation = 0;
  const begin = (result: AskResult) => {
    const current = ++generation;
    set({ result });
    return (next: AskResult) => {
      if (current === generation) set({ result: next });
    };
  };
  const searchCode = (project: string) => {
    const question = get().question.trim();
    if (question === "") return;
    const settle = begin({ kind: "code", search: { kind: "starting", step: "Starting" } });
    const report = (search: CodeSearch) => settle({ kind: "code", search });
    if (codeSearch === null) {
      report({ kind: "failed", message: "This window can't start an agent." });
      return;
    }
    void codeSearch(question, namedProject(project), report);
  };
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
      const settle = begin({ kind: "asking" });
      const asked = generation;
      const searchInstead = () => {
        if (asked === generation) searchCode(project);
      };
      const named = namedProject(project);
      askApi.ask(named === null ? { question } : { question, project: named }).then(
        (answer) =>
          notesAnswered(answer) ? settle({ kind: "answered", answer }) : searchInstead(),
        (error: unknown) =>
          notesUnavailable(error, named)
            ? searchInstead()
            : settle({ kind: "failed", problem: askProblem(error) }),
      );
    },
    searchCode,
  };
});

// An answer quotes what one member can view, so the next member to sign in must not find it.
useCodeitorisStatusStore.subscribe((state, previous) => {
  const signedIn = state.status?.account.state === "signed-in";
  if (!signedIn && previous.status?.account.state === "signed-in") {
    useAskStore.getState().setQuestion("");
  }
});
