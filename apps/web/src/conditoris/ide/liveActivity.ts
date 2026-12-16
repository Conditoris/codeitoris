/* oxlint-disable t3code/no-untranslated-copy -- Fork copy stays English so the fork never patches upstream's translation catalogs. */
import type { ThreadStructureTurnItem } from "@t3tools/client-runtime/state/models";
import { isOrchestrationV2WorkActive } from "@t3tools/contracts";
import { classifyToolActivity, collectToolFilePaths } from "@t3tools/shared/toolActivity";
import * as DateTime from "effect/DateTime";

import type { AgentWork, IdeAgent } from "./ideAgents";

type TouchKind = "reading" | "editing";

/** What an agent is doing now, or did last, in plain words. */
export interface LiveAction {
  readonly text: string;
  /** The file it is on, relative to the agent's folder, when the file is inside it. */
  readonly path: string | null;
  readonly at: number;
  readonly active: boolean;
}

interface LiveTouch {
  readonly path: string;
  readonly kind: TouchKind;
  readonly at: number;
  readonly active: boolean;
}

export interface AgentLiveActivity {
  readonly action: LiveAction | null;
  /** Files it read or edited lately, newest first, relative to its folder. */
  readonly touches: ReadonlyArray<LiveTouch>;
}

export const NO_ACTIVITY: AgentLiveActivity = { action: null, touches: [] };

/** How long a file the agent read stays in the tree after it moves on. Edited files stay. */
const RECENT_MS = 5 * 60_000;
/** Touches younger than this keep the agent's colour; older ones fade to grey. */
const FRESH_MS = 60_000;
// Only the latest items say what the agent is doing, and a long thread has thousands.
const SCANNED_ITEMS = 60;
const COMMAND_LENGTH = 60;

/** The shown agent and the subagents it started, at any depth. Never its siblings. */
export function liveScope(
  agents: ReadonlyArray<IdeAgent>,
  shownKey: string,
): ReadonlyArray<IdeAgent> {
  const start = agents.findIndex((agent) => agent.key === shownKey);
  if (start < 0) return [];
  const shown = agents[start]!;
  const end = agents.findIndex((agent, index) => index > start && agent.depth <= shown.depth);
  return agents.slice(start, end < 0 ? undefined : end);
}

const isWindowsPath = (path: string) => /^[a-z]:[\\/]/iu.test(path) || path.startsWith("\\\\");

/**
 * A tool's path relative to the agent's folder, or null when it points outside it. Relative paths
 * are taken as already relative to the folder.
 */
export function relativeToFolder(path: string, folder: string): string | null {
  const windows = isWindowsPath(folder) || isWindowsPath(path);
  const normalize = (value: string) =>
    (windows ? value.replaceAll("\\", "/") : value).replace(/\/+$/u, "");
  const target = normalize(path.trim());
  if (target === "") return null;
  const absolute = target.startsWith("/") || /^[a-z]:\//iu.test(target);
  if (!absolute) return target.replace(/^\.\//u, "") || null;
  const root = normalize(folder);
  const same = (a: string, b: string) => (windows ? a.toLowerCase() === b.toLowerCase() : a === b);
  const prefix = target.slice(0, root.length + 1);
  if (!same(prefix, `${root}/`)) return null;
  return target.slice(root.length + 1) || null;
}

const baseName = (path: string) => path.replaceAll("\\", "/").split("/").findLast(Boolean) ?? path;

// Streamed items lose updatedAt in the thread's structure.
function itemTime(item: ThreadStructureTurnItem): number {
  const time = item.startedAt ?? ("updatedAt" in item ? item.updatedAt : null);
  return time == null ? 0 : DateTime.toEpochMillis(time);
}

function firstLine(text: string, length: number) {
  const line = text.trim().split("\n")[0]!.trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function searchPattern(input: unknown): string | null {
  const fields = record(input);
  for (const key of ["pattern", "query", "regex"]) {
    const value = fields[key];
    if (typeof value === "string" && value.trim() !== "") return firstLine(value, COMMAND_LENGTH);
  }
  return null;
}

interface ItemReading {
  readonly verb: { readonly now: string; readonly past: string };
  readonly object: string | null;
  readonly paths: ReadonlyArray<string>;
  readonly touch: TouchKind | null;
}

const verb = (now: string, past: string) => ({ now, past });

function readItem(item: ThreadStructureTurnItem): ItemReading | null {
  switch (item.type) {
    case "file_change": {
      const paths = item.changes?.map((change) => change.path) ?? [item.fileName];
      return { verb: verb("Editing", "Edited"), object: null, paths, touch: "editing" };
    }
    case "command_execution":
      return {
        verb: verb("Running", "Ran"),
        object: firstLine(item.input, COMMAND_LENGTH) || "a command",
        paths: [],
        touch: null,
      };
    case "file_search":
      return {
        verb: verb("Searching for", "Searched for"),
        object: item.pattern ? firstLine(item.pattern, COMMAND_LENGTH) : "files",
        paths: [],
        touch: null,
      };
    case "web_search":
      return {
        verb: verb("Searching the web for", "Searched the web for"),
        object: item.patterns?.[0] ? firstLine(item.patterns[0], COMMAND_LENGTH) : "an answer",
        paths: [],
        touch: null,
      };
    case "dynamic_tool":
      return readTool(item.toolName, item.input, item.title);
    case "subagent":
      return { verb: verb("Running", "Ran"), object: "a subagent", paths: [], touch: null };
    case "reasoning":
      return { verb: verb("Thinking", "Thought"), object: null, paths: [], touch: null };
    case "assistant_message":
      return { verb: verb("Writing a reply", "Replied"), object: null, paths: [], touch: null };
    default:
      return null;
  }
}

function readTool(toolName: string | null, input: unknown, title: string | null): ItemReading {
  const kind = classifyToolActivity({
    itemType: "dynamic_tool_call",
    title: title ?? undefined,
    data: toolName === null ? {} : { toolName },
  });
  const paths = collectToolFilePaths(input);
  switch (kind) {
    case "read":
      return { verb: verb("Reading", "Read"), object: null, paths, touch: "reading" };
    case "file_change":
      return { verb: verb("Editing", "Edited"), object: null, paths, touch: "editing" };
    case "search":
      return {
        verb: verb("Searching for", "Searched for"),
        object: searchPattern(input) ?? "files",
        paths: [],
        touch: null,
      };
    case "command":
      return { verb: verb("Running", "Ran"), object: "a command", paths: [], touch: null };
    default: {
      const name = title?.trim() || toolName || "a tool";
      return { verb: verb("Using", "Used"), object: name, paths: [], touch: null };
    }
  }
}

const isRequest = (item: ThreadStructureTurnItem) =>
  item.type === "user_input_request" || item.type === "approval_request";

/**
 * What a thread's agent is doing, from the latest items in its thread: the call that is running,
 * else the last one it made, the files it read lately, and every file it edited.
 */
export function threadActivity(
  items: ReadonlyArray<ThreadStructureTurnItem>,
  folder: string | null,
): AgentLiveActivity {
  const latest = items.slice(-SCANNED_ITEMS).toSorted((a, b) => itemTime(b) - itemTime(a));
  const waiting = latest.find(
    (item) => isRequest(item) && isOrchestrationV2WorkActive(item.status),
  );
  let action: LiveAction | null =
    waiting === undefined
      ? null
      : { text: "Waiting for you", path: null, at: itemTime(waiting), active: true };
  const touches = new Map<string, LiveTouch>();
  for (const item of latest) {
    const reading = readItem(item);
    if (reading === null) continue;
    const active = isOrchestrationV2WorkActive(item.status);
    const at = itemTime(item);
    const inside = reading.paths.flatMap((path) => {
      const relative = folder === null ? null : relativeToFolder(path, folder);
      return relative === null ? [] : [relative];
    });
    if (reading.touch !== null) {
      for (const path of inside) {
        if (!touches.has(path)) touches.set(path, { path, kind: reading.touch, at, active });
      }
    }
    if (action === null || (active && !action.active)) {
      const shownPath = reading.paths[0];
      const object =
        reading.object ?? (shownPath === undefined ? null : (inside[0] ?? baseName(shownPath)));
      const words = active ? reading.verb.now : reading.verb.past;
      action = {
        text: object === null ? words : `${words} ${object}`,
        path: inside[0] ?? null,
        at,
        active,
      };
    }
  }
  // A finished subagent's edits are long out of the latest items, but its files still matter.
  for (const item of items.slice(0, -SCANNED_ITEMS).toReversed()) {
    const reading = readItem(item);
    if (reading?.touch !== "editing") continue;
    for (const path of reading.paths) {
      const relative = folder === null ? null : relativeToFolder(path, folder);
      if (relative === null) continue;
      const later = touches.get(relative);
      if (later === undefined) {
        touches.set(relative, {
          path: relative,
          kind: "editing",
          at: itemTime(item),
          active: false,
        });
      } else if (later.kind === "reading" && !later.active) {
        touches.set(relative, { ...later, kind: "editing" });
      }
    }
  }
  return { action, touches: [...touches.values()] };
}

/**
 * What a subagent without a thread is doing. Its session only records summaries, so there is no
 * file to point at.
 */
export function workActivity(work: AgentWork, running: boolean): AgentLiveActivity {
  const last = work.activity.at(-1);
  const text = last?.summary.trim() || work.progress;
  if (!text) return NO_ACTIVITY;
  const at = last === undefined ? Number.NaN : Date.parse(last.at);
  return {
    action: { text: firstLine(text, 120), path: null, at, active: running },
    touches: [],
  };
}

/** "12s", "4m", "2h": how long an action has run, or how long ago it ended. */
export function shortDuration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
}

type MarkTone = "now" | "fresh" | "fading";

export interface LiveMark {
  readonly agentKey: string;
  readonly initial: string;
  readonly colour: number;
  readonly tone: MarkTone;
  readonly title: string;
}

/** One in-scope agent's files, with where they sit in the tree. */
interface LiveTreeAgent {
  readonly key: string;
  readonly title: string;
  readonly colour: number;
  /** The top folder its files go under, when it works in a folder other than the shown one. */
  readonly root: string | null;
  readonly touches: ReadonlyArray<LiveTouch>;
}

export interface LiveTree {
  readonly paths: ReadonlyArray<string>;
  readonly marks: ReadonlyMap<string, ReadonlyArray<LiveMark>>;
}

export const agentInitial = (title: string) => title.trim().charAt(0).toLocaleUpperCase() || "?";

function ancestorFolders(path: string): ReadonlyArray<string> {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, index) => `${parts.slice(0, index + 1).join("/")}/`);
}

function markTone(touch: LiveTouch, now: number): MarkTone | null {
  if (touch.active) return "now";
  const age = now - touch.at;
  if (age > RECENT_MS) return touch.kind === "editing" ? "fading" : null;
  return age <= FRESH_MS ? "fresh" : "fading";
}

/**
 * The live tree: every file an in-scope agent edited or read lately and the folders above it,
 * each marked with the agents on it. An agent working in another folder gets its own top folder.
 */
export function liveTree(agents: ReadonlyArray<LiveTreeAgent>, now: number): LiveTree {
  const paths = new Set<string>();
  const marks = new Map<string, LiveMark[]>();
  const mark = (path: string, value: LiveMark) => {
    const list = marks.get(path) ?? [];
    if (!list.some((existing) => existing.agentKey === value.agentKey)) list.push(value);
    marks.set(path, list);
  };
  for (const agent of agents) {
    const initial = agentInitial(agent.title);
    for (const touch of agent.touches) {
      const tone = markTone(touch, now);
      if (tone === null) continue;
      const path = agent.root === null ? touch.path : `${agent.root}/${touch.path}`;
      for (const folder of ancestorFolders(path)) paths.add(folder);
      paths.add(path);
      const doing = touch.kind === "editing" ? "editing" : "reading";
      const did = touch.kind === "editing" ? "edited" : "read";
      mark(path, {
        agentKey: agent.key,
        initial,
        colour: agent.colour,
        tone,
        title: tone === "now" ? `${agent.title} is ${doing} this` : `${agent.title} ${did} this`,
      });
    }
    if (agent.root !== null && paths.has(`${agent.root}/`)) {
      mark(`${agent.root}/`, {
        agentKey: agent.key,
        initial,
        colour: agent.colour,
        tone: "now",
        title: `${agent.title}'s folder`,
      });
    }
  }
  return { paths: [...paths].toSorted(), marks };
}
