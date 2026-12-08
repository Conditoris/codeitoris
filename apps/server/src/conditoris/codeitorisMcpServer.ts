import type { McpServerConfig, ResolvedMcpServer, ThreadId } from "@t3tools/contracts";
import { backendEndpoint } from "@conditoris/client/client";
import { CODEITORIS_MCP_SERVER } from "@conditoris/client/localApi";
import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { agentTools } from "../mcp/resolveAgentTools.ts";
import type * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import type * as ProjectService from "../project/ProjectService.ts";

export const WORKING_DIRECTORY_HEADER = "Codeitoris-Working-Directory";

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

/** The Codeitoris entry with the folder the thread's agent works in, so its tools need no session id. */
export function withWorkingDirectory(
  tools: McpProviderSessionTools,
  workingDirectory: string,
): McpProviderSessionTools {
  if (!SENDABLE_PATH.test(workingDirectory)) return tools;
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
            (header) => header.name.toLowerCase() !== WORKING_DIRECTORY_HEADER.toLowerCase(),
          ),
          { name: WORKING_DIRECTORY_HEADER, value: workingDirectory, sensitive: false },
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
  workingDirectory: string,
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
  yield* Effect.forkDetach(openSession(session, folder));
  return withWorkingDirectory(tools, folder);
});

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
