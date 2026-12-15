import type {
  McpServerConfig,
  OrchestrationV2AppThreadLineage,
  ResolvedMcpServer,
  ThreadId,
} from "@t3tools/contracts";
import { backendEndpoint } from "@conditoris/client/client";
import { CODEITORIS_MCP_SERVER } from "@conditoris/client/localApi";
import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { agentTools } from "../mcp/resolveAgentTools.ts";
import type * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import type * as ProjectService from "../project/ProjectService.ts";

export const WORKING_DIRECTORY_HEADER = "Codeitoris-Working-Directory";
/** Names the thread, so threads that share a folder are separate backend sessions and tasks. */
export const THREAD_HEADER = "Codeitoris-Thread";
/** Names a subagent's parent thread, so the subagent works on its parent's task instead of its own. */
export const PARENT_THREAD_HEADER = "Codeitoris-Parent-Thread";

/** Where a thread's agent works, as the backend tells its sessions apart. */
export interface SessionPlace {
  readonly workingDirectory: string;
  readonly thread: string | null;
  /** The thread that spawned this one, for a subagent's thread. */
  readonly parentThread?: string | null;
}

/** The headers that name a session's place on `/mcp`. */
export function placeHeaders(place: SessionPlace): Record<string, string> {
  return {
    [WORKING_DIRECTORY_HEADER]: place.workingDirectory,
    ...(place.thread === null ? {} : { [THREAD_HEADER]: place.thread }),
    ...(place.parentThread == null ? {} : { [PARENT_THREAD_HEADER]: place.parentThread }),
  };
}

/** The entry that gives every Claude session the backend's tools, as this machine's session. */
export function codeitorisMcpServer(baseUrl: URL, token: string): McpServerConfig {
  return {
    enabled: true,
    transport: {
      type: "http",
      url: backendEndpoint(baseUrl, "/mcp").href,
      headers: [{ name: "Authorization", value: `Bearer ${token}`, sensitive: true }],
    },
  };
}

// Header values must be bytes a fetch client accepts, and the backend reads the header as is.
const SENDABLE_PATH = /^[\x20-\x7e]+$/;

export const isSendablePath = (path: string): boolean => SENDABLE_PATH.test(path);

/** The place with its threads dropped when they can't go in a header. */
function sendablePlace(place: SessionPlace): SessionPlace {
  if (place.thread !== null && !SENDABLE_PATH.test(place.thread)) {
    return { workingDirectory: place.workingDirectory, thread: null };
  }
  return place.parentThread == null || SENDABLE_PATH.test(place.parentThread)
    ? place
    : { ...place, parentThread: null };
}

/**
 * The Codeitoris entry with the folder the thread's agent works in and the thread itself, so its
 * tools need no session id and the thread gets a session and task of its own.
 */
export function withWorkingDirectory(
  tools: McpProviderSessionTools,
  place: SessionPlace,
): McpProviderSessionTools {
  if (!SENDABLE_PATH.test(place.workingDirectory)) return tools;
  const placeHeaderNames = new Set(
    [WORKING_DIRECTORY_HEADER, THREAD_HEADER, PARENT_THREAD_HEADER].map((name) =>
      name.toLowerCase(),
    ),
  );
  const headers = Object.entries(placeHeaders(sendablePlace(place))).map(([name, value]) => ({
    name,
    value,
    sensitive: false,
  }));
  let changed = false;
  const servers = tools.servers.map((server): ResolvedMcpServer => {
    if (server.name !== CODEITORIS_MCP_SERVER || server.transport.type !== "http") return server;
    changed = true;
    return {
      ...server,
      transport: {
        ...server.transport,
        headers: [
          ...server.transport.headers.filter(
            (header) => !placeHeaderNames.has(header.name.toLowerCase()),
          ),
          ...headers,
        ],
      },
    };
  });
  return changed ? agentTools(servers, tools.disabledSkills) : tools;
}

export interface CodeitorisSession {
  readonly baseUrl: URL;
  readonly token: string;
}

/** Registers a thread's session with the backend. Never fails. */
export type OpenBackendSession = (
  session: CodeitorisSession,
  place: SessionPlace,
) => Effect.Effect<void>;

// ProviderSessionManager is upstream and its layer takes no fork services, so the connection
// hands over a reader and the backend's session_open here when the server starts.
let readSession: Effect.Effect<CodeitorisSession | null> = Effect.succeed(null);
let openSession: OpenBackendSession = () => Effect.void;

export function registerCodeitorisSession(
  reader: Effect.Effect<CodeitorisSession | null>,
  opener: OpenBackendSession,
): void {
  readSession = reader;
  openSession = opener;
}

/**
 * The `codeitoris` name belongs to the sign-in. Whatever settings, a project or a thread did to
 * that entry, a signed-in machine gets the canonical one and a signed-out machine gets none.
 */
export function withLockedEntry(
  tools: McpProviderSessionTools,
  session: CodeitorisSession | null,
): McpProviderSessionTools {
  const others = tools.servers.filter((server) => server.name !== CODEITORIS_MCP_SERVER);
  const servers =
    session === null
      ? others
      : [
          ...others,
          {
            name: CODEITORIS_MCP_SERVER,
            transport: codeitorisMcpServer(session.baseUrl, session.token).transport,
          },
        ].toSorted((left, right) => left.name.localeCompare(right.name));
  const locked = agentTools(servers, tools.disabledSkills);
  return locked.fingerprint === tools.fingerprint ? tools : locked;
}

/**
 * Called where upstream resolves a thread's MCP servers, once per provider session start. The
 * thread's worktree, or else its project's folder, gets a backend session opened in the
 * background, since agents rarely call `session_open`. A thread that can't be read keeps the
 * entry without the header, and the agent names its folder in `session_open` instead.
 */
export const withCodeitorisMcpServer = Effect.fn("Codeitoris.withMcpServer")(function* (
  resolved: McpProviderSessionTools,
  threadId: ThreadId,
  projectionStore: ProjectionStore.ProjectionStoreV2["Service"],
  projectService: Option.Option<ProjectService.ProjectService["Service"]>,
) {
  const session = yield* readSession;
  const tools = withLockedEntry(resolved, session);
  if (session === null) return tools;
  const folder = yield* workingDirectoryOf(threadId, projectionStore, projectService).pipe(
    Effect.orElseSucceed(() => null),
  );
  if (folder === null || !SENDABLE_PATH.test(folder)) return tools;
  const parentThread = yield* projectionStore.getThread(threadId).pipe(
    Effect.map((thread) => subagentParentOf(thread.lineage)),
    Effect.orElseSucceed(() => null),
  );
  const place = sendablePlace({ workingDirectory: folder, thread: threadId, parentThread });
  yield* Effect.forkDetach(openSession(session, place));
  return withWorkingDirectory(tools, place);
});

/** The thread a subagent's thread was spawned from, or null for any other thread. */
function subagentParentOf(lineage: OrchestrationV2AppThreadLineage): ThreadId | null {
  return lineage.relationshipToParent === "subagent" ? lineage.parentThreadId : null;
}

/** The thread's worktree, or else its project's folder. */
export const workingDirectoryOf = Effect.fn("Codeitoris.workingDirectoryOf")(function* (
  threadId: ThreadId,
  projectionStore: ProjectionStore.ProjectionStoreV2["Service"],
  projectService: Option.Option<ProjectService.ProjectService["Service"]>,
) {
  const thread = yield* projectionStore.getThread(threadId);
  if (thread.worktreePath !== null) return thread.worktreePath;
  if (Option.isNone(projectService)) return null;
  const project = yield* projectService.value.getById(thread.projectId);
  return Option.isSome(project) ? project.value.workspaceRoot : null;
});
