import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { deriveThreadSubagentsOverview } from "@t3tools/client-runtime/state/thread-subagents";

import {
  useDescendantSubagentShells,
  useHiddenThreadKeys,
  useQuietThreadProjection,
  useReopenedRemoteTasks,
} from "~/state/entities";

import { type IdeAgent, ideAgents } from "./ideAgents";
import type { SessionRow } from "./sessionModel";

const NO_AGENTS: ReadonlyArray<IdeAgent> = [];

/**
 * The open session's agents, from the same overview the chat view's subagents panel reads: the
 * session's projection for subagents without a thread of their own, and its family's shells for
 * those with one. The caller keeps the family loaded, since the shell leaves idle subagents out.
 */
export function useIdeAgents(session: SessionRow | null): ReadonlyArray<IdeAgent> {
  const ref =
    session === null ? null : scopeThreadRef(session.thread.environmentId, session.thread.id);
  const projection = useQuietThreadProjection(ref)?.projection ?? null;
  const shells = useDescendantSubagentShells(ref);
  const hidden = useHiddenThreadKeys();
  const reopened = useReopenedRemoteTasks(ref);
  if (session === null || ref === null) return NO_AGENTS;
  const overview = deriveThreadSubagentsOverview({
    currentThreadId: ref.threadId,
    projection,
    shells,
    reopenedRemoteTaskIds: reopened,
    isThreadHidden: (threadId) =>
      hidden.has(threadKey({ environmentId: ref.environmentId, threadId })),
  });
  return ideAgents(session, overview);
}
