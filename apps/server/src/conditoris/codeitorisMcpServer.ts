import type { McpServerConfig, ResolvedMcpServer, ThreadId } from "@t3tools/contracts";
import { backendEndpoint } from "@conditoris/client/client";
import type { McpProviderSessionTools } from "@t3tools/provider-core/server/mcpSession";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { agentTools } from "../mcp/resolveAgentTools.ts";
import type * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import type * as ProjectService from "../project/ProjectService.ts";

/** The `mcpServers` key Codeitoris writes on sign-in and removes on sign-out. */
export const CODEITORIS_MCP_SERVER = "codeitoris";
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

/**
 * Called where upstream resolves a thread's MCP servers. The thread's worktree, or else its
 * project's folder, is where its agent runs. A thread that can't be read keeps the entry without
 * the header, and the agent names its folder in `session_open` instead.
 */
export const withCodeitorisWorkingDirectory = (
  tools: McpProviderSessionTools,
  threadId: ThreadId,
  projectionStore: ProjectionStore.ProjectionStoreV2["Service"],
  projectService: Option.Option<ProjectService.ProjectService["Service"]>,
): Effect.Effect<McpProviderSessionTools> => {
  if (!tools.servers.some((server) => server.name === CODEITORIS_MCP_SERVER)) {
    return Effect.succeed(tools);
  }
  return Effect.gen(function* () {
    const thread = yield* projectionStore.getThread(threadId);
    if (thread.worktreePath !== null) return withWorkingDirectory(tools, thread.worktreePath);
    if (Option.isNone(projectService)) return tools;
    const project = yield* projectService.value.getById(thread.projectId);
    return Option.isSome(project)
      ? withWorkingDirectory(tools, project.value.workspaceRoot)
      : tools;
  }).pipe(Effect.orElseSucceed(() => tools));
};
