/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import { ChevronDownIcon } from "lucide-react";

import { cn } from "~/lib/utils";

import { StatusPill } from "../StatusPill";
import { agentStatePresentation, type IdeAgent } from "./ideAgents";

const MAX_INDENT = 4;

// Picking an agent with another thread remounts the workspace and this list with it. The new
// list takes focus back so keyboard users keep their place.
let refocusShown = false;

const focusIfPicked = (row: HTMLButtonElement | null) => {
  if (row === null || !refocusShown) return;
  refocusShown = false;
  row.focus();
};

function workingCount(agents: ReadonlyArray<IdeAgent>) {
  return agents.filter((agent) => agent.depth > 0 && agent.state === "working").length;
}

/**
 * The open session's main agent and its subagents, nested as they were started, above the
 * files. Picking one shows its folder, changes and chat, or for a subagent without a thread,
 * what it was asked and what it did.
 */
export function IdeAgentList({
  agents,
  shownKey,
  expanded,
  onExpanded,
  onOpen,
}: {
  readonly agents: ReadonlyArray<IdeAgent>;
  readonly shownKey: string;
  readonly expanded: boolean;
  readonly onExpanded: (expanded: boolean) => void;
  readonly onOpen: (agent: IdeAgent) => void;
}) {
  const subagents = agents.length - 1;
  const working = workingCount(agents);
  return (
    <section
      aria-label="Agents"
      className={cn("flex min-h-0 shrink-0 flex-col border-b", expanded && "max-h-[45%]")}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => onExpanded(!expanded)}
        className="flex h-9 shrink-0 items-center gap-2 px-3 text-left text-xs outline-none hover:bg-accent/50 focus-visible:bg-accent"
      >
        <span className="font-medium">Agents</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {working > 0
            ? `${working} of ${subagents} working`
            : `${subagents} ${subagents === 1 ? "subagent" : "subagents"}`}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", !expanded && "-rotate-90")}
        />
      </button>
      {expanded ? (
        <ul className="m-0 min-h-0 list-none overflow-y-auto p-0 pb-1">
          {agents.map((agent) => {
            const presentation = agentStatePresentation(agent.state);
            const shown = agent.key === shownKey;
            return (
              <li key={agent.key}>
                <button
                  type="button"
                  ref={shown ? focusIfPicked : undefined}
                  aria-current={shown ? "true" : undefined}
                  onClick={() => {
                    // A remote agent may open the chat view, which has no list to focus.
                    refocusShown = agent.target.kind !== "remote";
                    onOpen(agent);
                  }}
                  style={{ paddingInlineStart: `${12 + Math.min(agent.depth, MAX_INDENT) * 14}px` }}
                  className={cn(
                    "flex h-7 w-full items-center gap-2 pe-2 text-left text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent",
                    shown && "bg-accent font-medium text-accent-foreground hover:bg-accent",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{agent.title}</span>
                  {agent.target.kind === "remote" ? (
                    <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground">
                      on {agent.target.remote.label}
                    </span>
                  ) : null}
                  {agent.depth === 0 && agent.state === "idle" ? null : (
                    <StatusPill
                      tone={presentation.tone}
                      glyph={presentation.glyph}
                      label={presentation.label}
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
