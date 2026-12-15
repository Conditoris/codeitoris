import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { useLocation } from "@tanstack/react-router";

export const IDE_PATH = "/ide";

/**
 * The session the URL names. `env` can come without `thread`. `agent` names a subagent of that
 * thread with no thread of its own, whose work shows in place of the open files.
 */
export interface IdeSearch {
  readonly env?: string;
  readonly thread?: string;
  readonly agent?: string;
  readonly reviewDraft?: string;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : undefined);

export function parseIdeSearch(search: Record<string, unknown>): IdeSearch {
  const env = text(search.env);
  const thread = text(search.thread);
  const agent = text(search.agent);
  const reviewDraft = text(search.reviewDraft);
  return {
    ...(env === undefined ? {} : { env }),
    ...(thread === undefined ? {} : { thread }),
    ...(agent === undefined ? {} : { agent }),
    ...(reviewDraft === undefined ? {} : { reviewDraft }),
  };
}

// Read from the location, so the fallback knows the session even before the route has matched.
export const useIdeSearch = (): IdeSearch =>
  parseIdeSearch(useLocation({ select: (location) => location.search }) as Record<string, unknown>);

/** The thread the IDE page has open, or null on any other page. */
export function useIdeThreadRef(): ScopedThreadRef | null {
  // A string, so the sidebar re-renders only when the open thread changes.
  const key = useLocation({
    select: (location) => {
      if (location.pathname !== IDE_PATH) return null;
      const { env, thread } = parseIdeSearch(location.search as Record<string, unknown>);
      return env === undefined || thread === undefined ? null : JSON.stringify([env, thread]);
    },
  });
  if (key === null) return null;
  const [env, thread] = JSON.parse(key) as [string, string];
  return scopeThreadRef(env as EnvironmentId, thread as ThreadId);
}
