import { useAtomValue } from "@effect/atom-react";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { environmentThreadDetails } from "~/state/threads";

import type { IdeAgent } from "./ideAgents";
import { type AgentLiveActivity, NO_ACTIVITY, threadActivity, workActivity } from "./liveActivity";

/** An agent in Live mode's scope, with the thread and folder its activity comes from. */
export interface LiveAgent {
  readonly agent: IdeAgent;
  readonly ref: ScopedThreadRef | null;
  readonly folder: string | null;
}

export interface LiveAgentActivity extends LiveAgent {
  readonly activity: AgentLiveActivity;
}

// One atom per set of threads, so the hook reads any number of them. Each thread's structure
// holds through streamed text, so a running agent updates this on tool calls, not on tokens.
const liveThreadsAtom = Atom.family((keys: string) =>
  Atom.make((get): ReadonlyArray<EnvironmentThreadStructure | null> =>
    keys === ""
      ? []
      : keys
          .split("\n")
          .map((key) => get(environmentThreadDetails.quietThreadAtom(parseThreadKey(key)))),
  ).pipe(Atom.setIdleTTL(0), Atom.withLabel(`ide-live-threads:${keys}`)),
);

const derived = new WeakMap<object, Map<string, AgentLiveActivity>>();

function cachedThreadActivity(
  thread: EnvironmentThreadStructure,
  folder: string | null,
): AgentLiveActivity {
  const items = thread.projection.turnItems;
  const byFolder = derived.get(items) ?? new Map<string, AgentLiveActivity>();
  derived.set(items, byFolder);
  const key = folder ?? "";
  let activity = byFolder.get(key);
  if (activity === undefined) {
    activity = threadActivity(items, folder);
    byFolder.set(key, activity);
  }
  return activity;
}

/** What each agent in scope is doing, kept current by its thread's stream while mounted. */
export function useLiveActivity(
  agents: ReadonlyArray<LiveAgent>,
): ReadonlyArray<LiveAgentActivity> {
  const refs = agents.flatMap((entry) => (entry.ref === null ? [] : [threadKey(entry.ref)]));
  const threads = useAtomValue(liveThreadsAtom(refs.join("\n")));
  const byKey = new Map(refs.map((key, index) => [key, threads[index] ?? null] as const));
  return agents.map((entry) => {
    const { agent, ref, folder } = entry;
    if (agent.target.kind === "work") {
      return { ...entry, activity: workActivity(agent.target.work, agent.state === "working") };
    }
    const thread = ref === null ? null : (byKey.get(threadKey(ref)) ?? null);
    return {
      ...entry,
      activity: thread === null ? NO_ACTIVITY : cachedThreadActivity(thread, folder),
    };
  });
}
