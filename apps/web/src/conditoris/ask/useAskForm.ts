import type { AskAnswerView } from "@conditoris/client/ask";
import type { ProjectView } from "@conditoris/client/memory";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useState } from "react";

import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useProjects } from "~/state/entities";

import { loadCatalogProjects, memberAccess } from "../memberAccess";
import { messageOf, useBackendData } from "../useBackendData";
import { catalogueProjectOf, followUpProject } from "./askModel";
import { ALL_PROJECTS, useAskStore } from "./askStore";
import { offerToReplaceDraft } from "./keptDraft";

const loadProjects = (wanted: boolean): Promise<ReadonlyArray<ProjectView> | null> =>
  wanted ? loadCatalogProjects() : Promise.resolve(null);

/** Opens a draft in a local project of the answer's project, with the follow-up prompt in it. */
function useContinueInChat(
  answer: AskAnswerView | null,
  repoProjects: ReadonlyMap<string, string>,
) {
  const { activeThread, activeDraftThread, handleNewThread } = useHandleNewThread();
  const localProjects = useProjects();
  const active = activeThread ?? activeDraftThread;
  const activeKey =
    active == null
      ? null
      : scopedProjectKey(scopeProjectRef(active.environmentId, active.projectId));
  const candidates = localProjects
    .filter((project) => project.isScratch !== true)
    .map((project) => ({
      key: scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      repositoryIdentity: project.repositoryIdentity,
      project,
    }));
  const activeProject = candidates.find((candidate) => candidate.key === activeKey) ?? null;
  const target =
    answer === null
      ? null
      : followUpProject(candidates, activeKey, answer.followUp.project ?? null, repoProjects);

  const start = (onStarted: () => void, onFailed: (message: string) => void) => {
    if (answer === null || target === null) return;
    const prompt = answer.followUp.prompt;
    const ref = scopeProjectRef(target.project.environmentId, target.project.id);
    handleNewThread(ref, { prompt }).then(
      (opened) => {
        if (opened === null) {
          onFailed("Codeitoris could not open a new chat.");
          return;
        }
        onStarted();
        offerToReplaceDraft(opened.draftId, prompt, {
          projectTitle: target.project.title,
          action: "Replace it with the follow-up",
        });
      },
      (error: unknown) => onFailed(messageOf(error)),
    );
  };

  return {
    openProject: catalogueProjectOf(activeProject?.repositoryIdentity, repoProjects),
    target: target?.project ?? null,
    start,
  };
}

/**
 * The ask form's state, shared by the header field and the dialog. `active` turns true once the
 * person goes to ask, so a header that nobody asks from never loads the catalogue.
 */
export function useAskForm(active: boolean) {
  const catalogue = useBackendData(active, loadProjects);
  const loaded = catalogue.state.kind === "loaded" ? catalogue.state : null;
  const projects = loaded?.data ?? [];
  const repoProjects = memberAccess([], projects).repoProjects;
  const { question, setQuestion, pickedProject, pickProject, result, ask, searchCode } =
    useAskStore();
  const [continueError, setContinueError] = useState<string | null>(null);
  const answer = result.kind === "answered" ? result.answer : null;
  const chat = useContinueInChat(answer, repoProjects);
  const project = pickedProject ?? chat.openProject ?? ALL_PROJECTS;

  const askAbout = (scope: string) => {
    setContinueError(null);
    ask(scope);
  };

  return {
    question,
    setQuestion,
    projects,
    /** False until the catalogue has answered or failed, so nothing is said to be missing from it. */
    projectsKnown:
      loaded === null
        ? catalogue.state.kind === "failed"
        : loaded.data !== null || loaded.staleBecause !== null,
    project,
    pickProject,
    result,
    canAsk: result.kind !== "asking" && question.trim() !== "",
    ask: () => askAbout(project),
    askAll: () => {
      pickProject(ALL_PROJECTS);
      askAbout(ALL_PROJECTS);
    },
    searchCode: () => searchCode(project),
    searchCodeIn: (slug: string) => {
      pickProject(slug);
      searchCode(slug);
    },
    continueError,
    continueIn: chat.target,
    continueInChat: (onStarted: () => void) => chat.start(onStarted, setContinueError),
  };
}

export type AskForm = ReturnType<typeof useAskForm>;
