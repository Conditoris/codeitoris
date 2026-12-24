/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { WorktreeView } from "@conditoris/client/worktree";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useState } from "react";

import { Switch } from "~/components/ui/switch";
import { useNowSecond } from "~/hooks/useNowSecond";

import { StatusPill } from "../StatusPill";
import { agentStatePresentation, type IdeAgent } from "./ideAgents";
import type { TreeMode } from "./ideLayout";
import { agentInitial, liveTree, shortDuration, type LiveAction } from "./liveActivity";
import { agentColour } from "./liveColours";
import { type LiveAgent, type LiveAgentActivity, useLiveActivity } from "./useLiveActivity";
import { WorktreeTree } from "./WorktreeTree";

const folderName = (folder: string) =>
  folder.replaceAll("\\", "/").split("/").findLast(Boolean) ?? folder;

function actionText(entry: LiveAgentActivity): string {
  if (entry.agent.state === "needsYou") return "Waiting for you";
  return entry.activity.action?.text ?? "No activity yet";
}

function actionTime(action: LiveAction | null, now: number): string | null {
  if (action === null || !Number.isFinite(action.at) || action.at <= 0) return null;
  const elapsed = shortDuration(now - action.at);
  return action.active ? elapsed : `${elapsed} ago`;
}

function ActivityLine({
  entry,
  colour,
  now,
  onOpen,
}: {
  readonly entry: LiveAgentActivity;
  readonly colour: number;
  readonly now: number;
  readonly onOpen: () => void;
}) {
  const { agent, activity } = entry;
  const presentation = agentStatePresentation(agent.state);
  const time = actionTime(activity.action, now);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left outline-none hover:bg-accent/50 focus-visible:bg-accent"
      >
        <span className="flex w-full items-center gap-2 text-sm">
          <span
            aria-hidden
            className="w-3 shrink-0 text-center text-xs font-semibold"
            style={{ color: agentColour(colour) }}
          >
            {agentInitial(agent.title)}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{agent.title}</span>
          <StatusPill
            tone={presentation.tone}
            glyph={presentation.glyph}
            label={presentation.label}
          />
        </span>
        <span className="flex w-full items-center gap-2 ps-5 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">{actionText(entry)}</span>
          {time === null ? null : <span className="shrink-0 tabular-nums">{time}</span>}
        </span>
      </button>
    </li>
  );
}

/**
 * Live mode: what the shown agent and its subagents are doing, one line each, over the files
 * they are reading and editing. Clicking a line opens that agent on its current file.
 */
export function LiveFiles({
  agents,
  shownFolder,
  environmentId,
  worktree,
  worktreeError,
  mode,
  onMode,
  selectedPath,
  onOpenFile,
  onOpenAgent,
}: {
  /** The shown agent first, then its subagents. */
  readonly agents: ReadonlyArray<LiveAgent>;
  readonly shownFolder: string;
  readonly environmentId: EnvironmentId;
  readonly worktree: WorktreeView | null;
  readonly worktreeError: string | null;
  readonly mode: TreeMode;
  readonly onMode: (mode: TreeMode) => void;
  readonly selectedPath: string | null;
  readonly onOpenFile: (path: string) => void;
  /** Shows the agent, and the file when it names one in the agent's folder. */
  readonly onOpenAgent: (agent: IdeAgent, path: string | null) => void;
}) {
  const now = useNowSecond();
  const [follow, setFollow] = useState(false);
  const entries = useLiveActivity(agents);
  const roots = entries.map((entry) =>
    entry.folder === null || entry.folder === shownFolder ? null : folderName(entry.folder),
  );
  const tree = liveTree(
    entries.map((entry, index) => ({
      key: entry.agent.key,
      title: entry.agent.title,
      colour: index,
      root: roots[index]!,
      touches: entry.activity.touches,
    })),
    now,
  );

  const openTreePath = (path: string) => {
    const index = roots.findIndex((root) => root !== null && path.startsWith(`${root}/`));
    if (index < 0) {
      onOpenFile(path);
      return;
    }
    onOpenAgent(entries[index]!.agent, path.slice(roots[index]!.length + 1));
  };

  const shown = entries[0];
  const followedPath =
    shown?.activity.action?.active === true && roots[0] === null
      ? shown.activity.action.path
      : null;
  const followFile = useEffectEvent((path: string | null, following: boolean) => {
    if (following && path !== null && path !== selectedPath) onOpenFile(path);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follow mode opens the file the shown agent moves to; the agent's stream drives it, not this page's state.
  useEffect(() => followFile(followedPath, follow), [followedPath, follow]);

  const working = entries.filter((entry) => entry.agent.state === "working").length;
  const banner = (
    <section aria-label="Agent activity" className="flex max-h-[45%] shrink-0 flex-col border-b">
      <div className="flex h-8 shrink-0 items-center gap-2 px-3 text-xs">
        <span role="status" className="min-w-0 flex-1 truncate text-muted-foreground">
          {working > 0
            ? `${working} ${working === 1 ? "agent" : "agents"} working`
            : "No agent here is working right now."}
        </span>
        <label className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
          Follow
          <Switch size="sm" checked={follow} onCheckedChange={setFollow} />
        </label>
      </div>
      <ul className="m-0 min-h-0 list-none overflow-y-auto p-0 pb-1">
        {entries.map((entry, index) => (
          <ActivityLine
            key={entry.agent.key}
            entry={entry}
            colour={index}
            now={now}
            onOpen={() => onOpenAgent(entry.agent, entry.activity.action?.path ?? null)}
          />
        ))}
      </ul>
    </section>
  );

  return (
    <WorktreeTree
      environmentId={environmentId}
      folder={shownFolder}
      worktree={worktree}
      worktreeError={worktreeError}
      mode={mode}
      onMode={onMode}
      live={tree}
      banner={entries.length === 0 ? null : banner}
      selectedPath={selectedPath}
      onOpenFile={openTreePath}
    />
  );
}
