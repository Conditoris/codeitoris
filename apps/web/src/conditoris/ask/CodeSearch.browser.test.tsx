import type { AskAnswerView } from "@conditoris/client/ask";
import type { CodeitorisStatus } from "@conditoris/client/localApi";
import type { ProjectView } from "@conditoris/client/memory";
import type { RouteRequest, RouteView } from "@conditoris/client/route";
import { createMemoryHistory } from "@tanstack/react-router";
import { ORCHESTRATION_V2_WS_METHODS, ProjectId, WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";
import { AppRoot } from "~/AppRoot";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import { readProjects } from "~/state/entities";

import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";

const FOLDER = { path: "/workspace/Global/claims", name: "claims" };

const state = vi.hoisted(() => ({
  ask: vi.fn<(request: unknown) => Promise<AskAnswerView>>(),
  route: vi.fn<(request: RouteRequest) => Promise<RouteView>>(),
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
vi.mock(import("./askApi"), () => ({ askApi: { ask: (request) => state.ask(request) } }));
vi.mock("../routing/routeApi", () => ({
  routeApi: { route: (request: RouteRequest) => state.route(request) },
}));
vi.mock(import("../memberAccess"), async (original) => ({
  ...(await original()),
  loadCatalogProjects: async (): Promise<ProjectView[]> => [
    { slug: "global", displayName: "Global", repos: [{ name: "acme/claims" }] },
  ],
}));
vi.mock(import("../codeitorisApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    codeitorisApi: {
      ...actual.codeitorisApi,
      folderRepos: async () => [{ folder: FOLDER.path, name: "acme/claims" }],
      serverProjectsRoot: async () => "/workspace",
    },
  };
});

import { useCodeitorisStatusStore } from "../codeitorisStatusStore";
import { useAskStore } from "./askStore";

const signedIn = {
  backendUrl: "https://backend.example.com",
  account: { state: "signed-in", session: { id: "s1", member: { id: "me" } } },
  reachability: { reachable: true, checkedAt: "2026-12-14T00:00:00.000Z" },
  signIn: { phase: "idle" },
} as unknown as CodeitorisStatus;

interface Launch {
  readonly threadId: string;
  readonly projectId: string;
  readonly workspaceStrategy: unknown;
  readonly initialMessage?: { readonly text: string };
}

it("starts an agent in its own worktree when the notes don't have the answer", async () => {
  const answered = threadWithHistory("thread-answered", 1);
  using _environment = installFakeEnvironment([answered], {
    extraProjects: [
      {
        id: ProjectId.make("project-global"),
        title: "Global",
        trackedFolders: [{ ...FOLDER, discovered: true }],
      } as never,
    ],
  });
  const launches: Launch[] = [];
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (input: Launch) => {
    launches.push(input);
    return Effect.never;
  });
  using _layout = answerRpc(WS_METHODS.workspaceLayoutCommands, () =>
    Effect.succeed({ commands: [] }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useCodeitorisStatusStore.setState({
    status: signedIn,
    loadError: null,
    refresh: async () => undefined,
  });
  const question = "Where do claim borders stop?";
  state.ask.mockResolvedValue({
    question,
    answer: "The notes don't say.",
    answered: false,
    sources: [],
    followUp: { prompt: question },
  });
  state.route.mockResolvedValue({
    project: { slug: "global", name: "Global", kind: "global", reason: "Matched claim." },
    confident: true,
    choices: [],
    repos: [{ repo: "acme/claims", owner: "global", matched: ["claim"] }],
    tasks: [],
    action: "new-task",
    ranking: "keywords",
  });

  await page.viewport(1440, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/learnings"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() =>
    expect(readProjects().map((project) => project.title)).toContain("Global"),
  );
  await userEvent.click(page.getByRole("textbox", { name: "Question" }));
  await userEvent.keyboard(`${question}{Enter}`);

  await expect.element(page.getByText("Starting an agent")).toBeVisible();
  await vi.waitFor(() => expect(launches).toHaveLength(1));
  expect(launches[0]).toMatchObject({
    projectId: "project-global",
    workspaceStrategy: { type: "worktree", baseRef: "HEAD", repositories: [{ path: FOLDER.path }] },
  });
  expect(launches[0]!.initialMessage!.text.startsWith(question)).toBe(true);
  expect(router.state.location.pathname).toBe("/learnings");

  // The launch above never finishes, so a chat that has answered stands in for the agent's.
  useAskStore.setState({
    result: {
      kind: "code",
      search: {
        kind: "chat",
        threadRef: { environmentId: ENVIRONMENT_ID, threadId: answered.id },
        cwd: "/workspace/Global",
      },
    },
  });
  const shown = page.getByRole("region", { name: "Answer" });
  await expect.element(shown.getByText(/so the layout no longer jumps/)).toBeVisible();
  await expect.element(shown.getByText("From the code")).toBeVisible();
});
