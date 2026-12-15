import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ProjectView } from "@conditoris/client/memory";
import type { RouteRequest, RouteTaskView, RouteView } from "@conditoris/client/route";
import { createMemoryHistory } from "@tanstack/react-router";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ORCHESTRATION_V2_WS_METHODS, ProjectId, WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { AppRoot } from "~/AppRoot";
// The draft route loads ChatView lazily, and its first transform takes several seconds.
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { readProjects } from "~/state/entities";

import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const FOLDERS = vi.hoisted(() => [
  { path: "/workspace/Global/claims", name: "claims", repo: "acme/claims" },
  { path: "/workspace/Global/core", name: "core", repo: "acme/core" },
]);

const state = vi.hoisted(() => ({
  route: vi.fn<(request: RouteRequest) => Promise<RouteView>>(),
  joined: [] as Array<{ thread: string; taskId: string }>,
  sessions: [] as unknown[],
  shells: [] as unknown[],
}));

// The socket is the only fake layer of the environment; the backend is the stubs below.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);
vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));
vi.mock(import("../deploy/pendingActionsStore"), async (original) => ({
  ...(await original()),
  usePendingActionsPolling: () => undefined,
}));
vi.mock("./routeApi", () => ({
  routeApi: {
    route: (request: RouteRequest) => state.route(request),
    joinOnOpen: async (thread: string, taskId: string) => {
      state.joined.push({ thread, taskId });
    },
  },
}));
vi.mock(import("../memberAccess"), async (original) => ({
  ...(await original()),
  loadCatalogProjects: async (): Promise<ProjectView[]> => [
    {
      slug: "global",
      displayName: "Global",
      repos: [{ name: "acme/claims" }, { name: "acme/core" }],
    },
    { slug: "alpha", displayName: "Alpha", repos: [{ name: "acme/alpha-core" }] },
  ],
}));
vi.mock(import("../codeitorisApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    codeitorisApi: {
      ...actual.codeitorisApi,
      folderRepos: async () => FOLDERS.map(({ path, repo }) => ({ folder: path, name: repo })),
      serverProjectsRoot: async () => "/workspace",
    },
  };
});
vi.mock(import("../board/boardApi"), async (original) => {
  const actual = await original();
  return { boardApi: { ...actual.boardApi, sessions: async () => state.sessions as never } };
});
vi.mock(import("../tickets/ticketsApi"), () => ({
  ticketsApi: { mine: async () => ({ state: "ready", tickets: [] }) } as never,
}));
// The person's own earlier thread on the task, with its worktree; the rest is the app's own state.
vi.mock(import("~/state/entities"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    readThreadShells: (() => [...actual.readThreadShells(), ...state.shells]) as never,
  };
});

import { CodeitorisApiError } from "../codeitorisApi";
import { useCodeitorisStatusStore } from "../codeitorisStatusStore";

const GLOBAL_ID = ProjectId.make("project-global");
const PROMPT = "Adjust claim borders to stop at region edges";

const signedIn = {
  backendUrl: "https://backend.example.com",
  account: {
    state: "signed-in",
    session: { id: "s1", deviceLabel: "laptop", member: { id: "me", displayName: "Me" } },
  },
  reachability: { reachable: true, checkedAt: "2026-12-14T00:00:00.000Z" },
  signIn: { phase: "idle" },
} as unknown as CodeitorisStatus;

const claimsTask = (mine: boolean): RouteTaskView => ({
  id: "task-1",
  title: "Fix claim borders at region edges",
  project: "global",
  status: "active",
  owner: mine ? { id: "me", name: "Me" } : { id: "ana", name: "Ana" },
  mine,
  canJoin: true,
  repos: ["acme/claims"],
  branches: [],
  lastActivityAt: "2026-12-14T09:00:00Z",
  why: "Same repository and words.",
});

const answer = (patch: Partial<RouteView> = {}): RouteView => ({
  project: { slug: "global", name: "Global", kind: "global", reason: "Matched claim." },
  confident: true,
  choices: [],
  repos: [
    { repo: "acme/claims", owner: "global", matched: ["claim"] },
    { repo: "acme/core", owner: "global", matched: ["borders"] },
  ],
  tasks: [],
  action: "new-task",
  ranking: "keywords",
  ...patch,
});

let drafts = 0;

async function openStartScreen() {
  state.route.mockReset();
  state.joined = [];
  state.sessions = [];
  state.shells = [];
  const environment = installFakeEnvironment([], {
    acceptCommands: true,
    // The server folder, with the repositories the server found inside it.
    extraProjects: [
      {
        id: GLOBAL_ID,
        title: "Global",
        trackedFolders: FOLDERS.map(({ path, name }) => ({ path, name, discovered: true })),
      } as never,
    ],
  });
  launches = [];
  // A new thread starts through launchThread; left unanswered, like a server still starting it.
  const launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (input: Launch) => {
    launches.push(input);
    return Effect.never;
  });
  // The server folder holds repositories but is not one itself, so new worktrees start from HEAD.
  const status = answerRpc(WS_METHODS.vcsRefreshStatus, () =>
    Effect.succeed({
      isRepo: false,
      hasPrimaryRemote: false,
      isDefaultRef: false,
      refName: null,
      hasWorkingTreeChanges: false,
      workingTree: { files: [], insertions: 0, deletions: 0 },
      hasUpstream: false,
      aheadCount: 0,
      behindCount: 0,
      pr: null,
    }),
  );
  const folders = answerRpc(WS_METHODS.workspaceListFolders, () =>
    Effect.succeed({
      folders: FOLDERS.map(({ path, name }) => ({ path, name, state: "git", discovered: true })),
    }),
  );
  const layout = answerRpc(WS_METHODS.workspaceLayoutCommands, () =>
    Effect.succeed({ commands: [] }),
  );
  useCodeitorisStatusStore.setState({
    status: signedIn,
    loadError: null,
    refresh: async () => undefined,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make(`draft-routing-${(drafts += 1)}`);
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), draftId);
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  return {
    draftId,
    write: async () => {
      await expect
        .element(page.getByRole("heading", { name: "What should we build?" }))
        .toBeVisible();
      // The send needs the projects, which arrive with the shell snapshot.
      await vi.waitFor(
        () => expect(readProjects().map((project) => project.title)).toContain("Global"),
        {
          timeout: 10_000,
        },
      );
      await userEvent.click(page.getByTestId("composer-editor"));
      await userEvent.keyboard(PROMPT);
    },
    [Symbol.asyncDispose]: async () => {
      await app[Symbol.asyncDispose]();
      launch[Symbol.dispose]();
      status[Symbol.dispose]();
      layout[Symbol.dispose]();
      folders[Symbol.dispose]();
      environment[Symbol.dispose]();
    },
  };
}

interface Launch {
  readonly threadId: string;
  readonly projectId: string;
  readonly workspaceStrategy:
    | { readonly type: "root" }
    | { readonly type: "existing_worktree"; readonly worktreePath: string }
    | {
        readonly type: "worktree";
        readonly repositories?: ReadonlyArray<{ readonly path: string }>;
      };
  readonly initialMessage?: { readonly text: string };
}

let launches: Launch[] = [];
const messages = () => launches;

describe("prompt routing through the real composer", () => {
  it("starts a new task in the routed server with worktrees for its repositories", async () => {
    await using screen = await openStartScreen();
    state.route.mockResolvedValue(answer());
    await screen.write();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    const [sent] = messages();
    expect(state.route).toHaveBeenCalledWith({ prompt: PROMPT, project: null });
    expect(sent?.initialMessage?.text).toBe(PROMPT);
    expect(sent?.projectId).toBe(GLOBAL_ID);
    expect(sent?.workspaceStrategy).toMatchObject({
      type: "worktree",
      repositories: [{ path: "/workspace/Global/claims" }, { path: "/workspace/Global/core" }],
    });
    expect(state.joined).toEqual([]);
  });

  it("goes into the person's own task in the worktree it already has", async () => {
    await using screen = await openStartScreen();
    state.sessions = [
      {
        mine: true,
        device: "laptop",
        taskId: "task-1",
        thread: "thread-old",
        workingDirectory: null,
      },
    ];
    state.shells = [
      {
        id: "thread-old",
        environmentId: ENVIRONMENT_ID,
        projectId: GLOBAL_ID,
        worktreePath: "/worktrees/fix-claims",
        branch: "fix-claims",
      },
    ];
    state.route.mockResolvedValue(
      answer({ action: "join-own", tasks: [claimsTask(true)], taskId: "task-1" }),
    );
    await screen.write();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    const [sent] = messages();
    expect(sent?.projectId).toBe(GLOBAL_ID);
    expect(sent?.workspaceStrategy).toMatchObject({
      type: "existing_worktree",
      worktreePath: "/worktrees/fix-claims",
    });
    expect(state.joined).toEqual([{ thread: sent?.threadId, taskId: "task-1" }]);
  });

  it("joins a teammate's task only when Join is pressed, then sends once", async () => {
    await using screen = await openStartScreen();
    state.route.mockResolvedValue(
      answer({ action: "join-teammate", tasks: [claimsTask(false)], taskId: "task-1" }),
    );
    await screen.write();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("button", { name: "Join" })).toBeVisible();
    expect(messages()).toEqual([]);
    expect(state.joined).toEqual([]);
    await userEvent.click(page.getByRole("button", { name: "Join" }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    const [sent] = messages();
    expect(sent?.initialMessage?.text).toBe(PROMPT);
    expect(sent?.projectId).toBe(GLOBAL_ID);
    expect(state.joined).toEqual([{ thread: sent?.threadId, taskId: "task-1" }]);
  });

  it("falls back to the app's project when the backend is down, and sends once on the next press", async () => {
    await using screen = await openStartScreen();
    state.route.mockRejectedValue(
      new CodeitorisApiError({ status: 0, code: null, detail: "unreachable" }),
    );
    await screen.write();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByText("Codeitoris can't reach the backend", { exact: false }))
      .toBeVisible();
    expect(messages()).toEqual([]);
    await userEvent.click(page.getByTestId("composer-editor"));
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0]?.projectId).toBe(PROJECT_ID);
    expect(messages()[0]?.initialMessage?.text).toBe(PROMPT);
    expect(state.route).toHaveBeenCalledTimes(1);
  });

  it("sends exactly once when send is pressed again while routing", async () => {
    await using screen = await openStartScreen();
    let reply = (_view: RouteView) => undefined as void;
    state.route.mockImplementation(() => new Promise((resolve) => (reply = resolve)));
    await screen.write();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Finding where this goes")).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{Enter}");
    reply(answer());
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    // Routing has finished once its line is gone; a second send would have started by then.
    await expect.element(page.getByText("Finding where this goes")).not.toBeInTheDocument();
    expect(messages()).toHaveLength(1);
    expect(state.route).toHaveBeenCalledTimes(1);
  });
});
